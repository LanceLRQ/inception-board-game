import {
  Assets,
  Container,
  Graphics,
  Sprite,
  type Application,
  type Filter,
  type Texture,
} from 'pixi.js';
import { getCardImageUrl } from '../../../../lib/cardImages';
import { cardCategoryOf } from '../../model/handDerive';
import {
  centerOf,
  DECK_SELECTORS,
  DISCARD_SELECTORS,
  layerAnchor,
  locate,
  PLAYED_SELECTORS,
  seatSelectors,
  viewportCenter,
} from '../anchors';
import type { PlayingCue } from '../fxQueue';
import type { TableVisuals } from './pixiFxEngine';
import {
  ease,
  feedback,
  flightPose,
  impactProgress,
  spawnBurstParticles,
  stepParticles,
  unit,
  type FxParticle,
  type Point,
  type qualityBudget,
} from './pixiFxMath';

const gold = 0xffce73,
  amber = 0xbd7930,
  ice = 0x65cfff,
  mint = 0x64ffd7,
  blood = 0xff254d;
const tones = { attack: blood, unlock: gold, support: ice };

interface SceneResources {
  app: Application;
  beamLayer: Container;
  cardLayer: Container;
  ringLayer: Container;
  glow: Texture;
  pool: Sprite[];
  foil: Filter;
  shock: Filter;
  budget: ReturnType<typeof qualityBudget>;
  hit: (amount: number) => void;
}

// 贴图在所有动作间共享。未送达或读取失败时保留描金的底图。
function cardArt(parent: Container, url: string | undefined, tint: number, round = false) {
  const card = parent.addChild(new Container());
  const back = card.addChild(new Graphics());
  if (round) back.circle(0, 0, 26);
  else back.roundRect(-36, -50, 72, 100, 5);
  back.fill(0x171520).stroke({ color: tint, width: 2 });
  back.poly([0, -18, 13, 0, 0, 18, -13, 0]).closePath().stroke({ color: tint, width: 1.5 });
  back.circle(0, 0, 7).stroke({ color: tint, width: 1 });
  if (!round) back.roundRect(-31, -45, 62, 90, 4).stroke({ color: tint, alpha: 0.48, width: 1 });
  if (url)
    void Assets.load<Texture>(url)
      .then((texture) => {
        if (card.destroyed) return;
        const art = card.addChild(new Sprite(texture));
        art.anchor.set(0.5);
        if (round) {
          art.setSize(55, 77);
          art.y = 9;
          art.mask = card.addChild(new Graphics().circle(0, 0, 25).fill(0xffffff));
        } else art.setSize(72, 100);
      })
      .catch(() => {
        /* 保留卡背 */
      });
  return card;
}

export function createCueScene(
  { id, cue, durationMs }: PlayingCue,
  table: TableVisuals,
  { app, beamLayer, cardLayer, ringLayer, glow, pool, shock, foil, budget, hit }: SceneResources,
) {
  const duration = durationMs / 1000;
  const center = centerOf(viewportCenter());
  const seat = (player: string) => centerOf(locate(seatSelectors(player, table.viewerSeat)));
  const deck = () => centerOf(locate(DECK_SELECTORS));
  const mobile = app.screen.width < 1024;
  const frames: Array<(t: number) => void> = [];
  const { particles: count, trauma } = feedback(cue, budget.particleScale);
  let particles: FxParticle[] = [];
  let color = gold;
  let stretch = 1;
  let mist = false;

  function light(parent: Container, tint: number) {
    const dot = parent.addChild(new Sprite(glow));
    dot.anchor.set(0.5);
    dot.tint = tint;
    dot.blendMode = 'add';
    return dot;
  }
  function ring(at: Point, tint: number, start: number, radius: number, span = 1 - start) {
    const g = ringLayer.addChild(new Graphics());
    g.position.copyFrom(at);
    g.circle(0, 0, radius)
      .stroke({ width: 5, color: tint, alpha: 0.13 })
      .circle(0, 0, radius)
      .stroke({ width: 1.4, color: tint });
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      g.arc(0, 0, radius * 0.88, angle, angle + 0.82).stroke({
        width: 2,
        color: tint,
        alpha: 0.72,
      });
    }
    frames.push((t) => {
      const u = unit((t - start) / span);
      g.scale.set(0.16 + 0.84 * (1 - (1 - u) ** 3));
      g.rotation = u * 0.85;
      g.alpha = ease(u * 9) * (1 - u) ** 1.6;
    });
  }
  function beam(from: Point, to: Point, tint: number, start: number, end: number) {
    const g = beamLayer.addChild(new Graphics());
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    g.position.copyFrom(from);
    g.rotation = Math.atan2(to.y - from.y, to.x - from.x);
    for (const [width, alpha] of [
      [14, 0.09],
      [5, 0.34],
      [2, 0.94],
    ] as const) {
      g.moveTo(0, 0).lineTo(length, 0).stroke({ width, color: tint, alpha });
    }
    g.moveTo(0, 0).lineTo(length, 0).stroke({ width: 0.7, color: 0xfff8df });
    const head = light(beamLayer, tint);
    frames.push((t) => {
      const u = unit((t - start) / (end - start));
      g.scale.x = ease(u * 2.8);
      head.position.set(from.x + (to.x - from.x) * g.scale.x, from.y + (to.y - from.y) * g.scale.x);
      head.setSize(66 + u * 46);
      g.alpha = head.alpha = ease(u * 7) * (1 - ease((u - 0.42) / 0.58));
    });
  }
  function column(at: Point, tint: number, start: number) {
    const pillar = beamLayer.addChild(new Container());
    pillar.position.copyFrom(at);
    for (let i = -2; i <= 2; i++) {
      const ray = light(pillar, i % 2 ? tint : gold);
      ray.position.set(i * 14, -100 + Math.abs(i) * 20);
      ray.setSize(i === 0 ? 84 : 14, 420 - Math.abs(i) * 70);
    }
    frames.push((t) => {
      const u = unit((t - start) / (1 - start));
      pillar.alpha = Math.sin(Math.PI * u) * 0.85;
      pillar.scale.set(0.65 + 0.6 * u, ease(u * 3));
    });
  }
  function impact(
    at: Point,
    start: number,
    options: Parameters<typeof spawnBurstParticles>[3] = {},
    wave = false,
  ) {
    const flare = light(beamLayer, color);
    flare.position.copyFrom(at);
    let fired = false;
    frames.push((t) => {
      const u = unit((t - start) / (1 - start));
      flare.alpha = ease(t / Math.max(start, 0.01)) * (1 - u) ** 3 * 0.86;
      flare.setSize(44 + Math.min(1, u * 5) * 190);
      if (t < start) return;
      if (!fired) {
        fired = true;
        hit(trauma);
        particles = spawnBurstParticles(at, count, id, {
          lifetime: (1 - start) * duration,
          ...options,
        });
        if (wave && budget.shockwave) {
          const uniforms = shock.resources.fx.uniforms;
          uniforms.uCenter.set([at.x / app.screen.width, at.y / app.screen.height]);
          uniforms.uTint.set([
            (color >> 16) / 255,
            ((color >> 8) & 255) / 255,
            (color & 255) / 255,
          ]);
          app.stage.filters = [shock];
        }
      }
      if (wave && budget.shockwave) shock.resources.fx.uniforms.uProgress = u;
    });
  }

  // 每个动作只测量一次锚点，静态几何也只在此时构建。
  switch (cue.kind) {
    case 'draw':
    case 'discard':
    case 'transfer':
    case 'bribe': {
      const bribe = cue.kind === 'bribe';
      const from =
        cue.kind === 'transfer'
          ? seat(cue.from)
          : cue.kind === 'discard' && cue.player !== null
            ? seat(cue.player)
            : bribe && table.master
              ? seat(table.master)
              : deck();
      const to =
        cue.kind === 'discard'
          ? centerOf(locate(DISCARD_SELECTORS))
          : seat(cue.kind === 'transfer' ? cue.to : cue.player);
      const cards = bribe
        ? ['bribe_back']
        : (cue.cards?.slice(0, 4) ??
          Array.from({ length: 'count' in cue ? Math.min(4, cue.count) : 0 }, () => 'action_back'));
      const span = bribe ? 0.68 : cards.length > 1 ? 0.74 : 1;
      if (bribe) {
        color = amber;
        mist = true;
        impact(to, 0.61, { speed: 78, rise: 54, gravity: 0 });
        ring(to, amber, 0.61, 82);
      }
      let emitted = 0;
      cards.forEach((card, i) => {
        const shadow = light(beamLayer, 0x06040a);
        shadow.blendMode = 'normal';
        const face = cardArt(cardLayer, getCardImageUrl(card), color);
        if (bribe) face.tint = 0xe0ac62;
        const delay = (i * (1 - span)) / Math.max(1, cards.length - 1);
        frames.push((t) => {
          const u = unit((t - delay) / span);
          const pos = flightPose(from, to, u, mobile ? 45 : 88);
          const scale = (mobile ? 0.58 : 0.87) * pos.scale;
          face.position.copyFrom(pos);
          face.scale.set(scale * (bribe ? 1 : pos.flip), scale);
          face.rotation = pos.tilt + (bribe ? (1 - ease(u)) * 2.5 : 0);
          face.alpha = ease(u * 7) * (1 - ease((u - 0.88) / 0.12));
          shadow.position.set(pos.x + 5, pos.y + 12 + pos.height * 38);
          shadow.setSize(120 * scale + pos.height * 45, 96 * scale);
          shadow.alpha = face.alpha * (0.64 - pos.height * 0.32);
          if (!bribe && i === 0) {
            const n = Math.floor(u * count) - emitted;
            if (n > 0) {
              particles.push(
                ...spawnBurstParticles(pos, n, id + emitted, {
                  speed: 42,
                  gravity: 42,
                  lifetime: 0.3,
                }),
              );
              emitted += n;
            }
          }
        });
      });
      break;
    }
    case 'play': {
      color = tones[cardCategoryOf(cue.card)];
      const from = seat(cue.player);
      const end = centerOf(locate(PLAYED_SELECTORS));
      const card = cardArt(cardLayer, getCardImageUrl(cue.card), color);
      card.filters = [foil];
      const uniforms = foil.resources.fx.uniforms;
      uniforms.uTint.set([(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255]);
      const size = Math.min(mobile ? 1.58 : 2.25, app.screen.height / 290);
      impact(center, 0.29, { speed: 260, gravity: 28 });
      ring(center, color, 0.27, 92 * size);
      ring(center, gold, 0.34, 77 * size);
      if (cue.target) beam(from, seat(cue.target), color, 0.42, 0.96);
      frames.push((t) => {
        const enter = unit(t / 0.31);
        const exit = unit((t - 0.72) / 0.28);
        const pos = exit ? flightPose(center, end, exit, 43) : flightPose(from, center, enter, 55);
        card.position.copyFrom(pos);
        card.rotation = pos.tilt;
        card.scale.set(
          0.36 +
            (size - 0.36) * ease(enter) * (1 - ease(exit)) +
            0.14 * Math.sin(Math.PI * unit((t - 0.23) * 6)),
        );
        card.alpha = ease(t * 10);
        uniforms.uProgress = ease((t - 0.08) / 0.72);
        uniforms.uDissolve = ease((exit - 0.35) / 0.65);
      });
      break;
    }
    case 'move':
    case 'revived':
    case 'died': {
      const death = cue.kind === 'died';
      const revive = cue.kind === 'revived';
      color = death ? blood : revive ? mint : ice;
      const from = death ? seat(cue.player) : layerAnchor(revive ? 0 : cue.from);
      const to = layerAnchor(death ? 0 : revive ? cue.layer : cue.to);
      if (death) {
        const origin = layerAnchor(cue.layer);
        beam(origin, from, blood, 0, 0.46);
        const cross = ringLayer.addChild(new Graphics());
        cross.position.copyFrom(from);
        cross.circle(0, 0, 42).stroke({ color: blood, width: 2.5 });
        for (let i = 0; i < 4; i++) {
          const x = Math.cos((i * Math.PI) / 2),
            y = Math.sin((i * Math.PI) / 2);
          cross
            .moveTo(30 * x, 30 * y)
            .lineTo(58 * x, 58 * y)
            .stroke({ color: blood, width: 3 });
        }
        cross
          .moveTo(-74, 48)
          .lineTo(74, -48)
          .stroke({ color: blood, width: 7 })
          .moveTo(-70, 45)
          .lineTo(70, -45)
          .stroke({ color: 0xfff6d7, width: 2 });
        frames.push((t) => {
          cross.scale.set(1.7 - 0.7 * ease(t / 0.24));
          cross.alpha = ease(t * 9) * (1 - ease((t - 0.24) * 4));
        });
        stretch = 3.7;
        impact(from, 0.24, { speed: 330, gravity: 480 }, true);
        ring(from, blood, 0.22, 135);
      } else if (revive) {
        column(from, mint, 0);
        column(to, mint, 0.31);
        impact(to, 0.16, { speed: 310, converge: true });
        ring(to, mint, 0.56, 106);
      } else {
        impact(to, 0.69, { speed: 220 });
        ring(to, ice, 0.67, 83);
      }
      for (let i = death ? 0 : 3; i >= 0; i--) {
        const pawn = cardLayer.addChild(new Container());
        const aura = light(pawn, color);
        aura.setSize(106);
        const art = cardArt(pawn, table.portraits.get(cue.player), color, true);
        if (i) art.tint = color;
        frames.push((t) => {
          const u = unit((t - (death ? 0.24 : 0.04) - i * 0.037) / (death ? 0.76 : 0.72));
          const p = flightPose(from, to, u, death ? -68 : mobile ? 48 : 98);
          pawn.position.copyFrom(p);
          pawn.scale.set((mobile ? 0.83 : 1.08) * (death ? 1 - ease(u) : p.scale));
          pawn.alpha = ease(t * 10) * (1 - ease((t - 0.76) / 0.24)) * (i ? 0.38 - i * 0.09 : 1);
          if (death) {
            pawn.rotation = u * 2.1;
            if (u > 0) art.tint = 0x46182c;
          }
        });
      }
      break;
    }
    case 'peek': {
      const at = layerAnchor(cue.layer, 'vault');
      beam(seat(cue.player), at, gold, 0, 0.9);
      for (let i = 0; i < 3; i++) ring(at, gold, 0.2 + i * 0.17, 88, 0.46);
      impact(at, 0.27, { speed: 64, gravity: 0 });
      break;
    }
    case 'lock': {
      const at = layerAnchor(cue.layer, 'lock');
      color = ice;
      stretch = 2.7;
      const cracks = ringLayer.addChild(new Graphics());
      cracks.position.copyFrom(at);
      for (let i = 0; i < 11; i++) {
        const angle = i * 2.39996;
        const r = 44 + (i % 4) * 11;
        cracks
          .moveTo(0, 0)
          .lineTo(Math.cos(angle + 0.23) * 24, Math.sin(angle + 0.23) * 24)
          .lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
          .stroke({ color: i % 2 ? ice : gold, width: i % 3 ? 1 : 2 });
      }
      frames.push((t) => {
        cracks.scale.set(ease(t * 4.5));
        cracks.alpha = 1 - ease((t - 0.24) * 2.7);
      });
      impact(at, 0.18, { speed: 220, gravity: 290 }, cue.to === 0);
      ring(at, ice, 0.14, 76);
      if (cue.to === 0) ring(at, gold, 0.23, 148);
      break;
    }
    case 'vault': {
      const at = layerAnchor(cue.layer, 'vault');
      const coin = cue.content === 'coin';
      color = coin ? amber : ice;
      if (coin && table.master) {
        const target = seat(table.master);
        beam(at, target, amber, 0.13, 0.94);
        for (let i = 0; i < 7; i++) {
          const star = light(beamLayer, gold);
          star.setSize(22 - i);
          frames.push((t) => {
            const u = unit((t - 0.16 - i * 0.043) / 0.56);
            star.position.copyFrom(flightPose(at, target, u, 48 + i * 5));
            star.alpha = Math.sin(Math.PI * u);
          });
        }
      } else if (!coin) column(at, ice, 0);
      impact(
        at,
        0.16,
        { rise: coin ? 50 : 220, gravity: 0, speed: coin ? 115 : 96, drag: 1 },
        true,
      );
      ring(at, coin ? amber : gold, 0.13, 154);
      ring(at, color, 0.28, 118);
      break;
    }
    case 'dice': {
      const base = light(beamLayer, gold);
      base.position.copyFrom(center);
      base.setSize(404, 213);
      frames.push((t) => {
        base.alpha = Math.sin(Math.PI * t) * 0.67;
      });
      ring(center, gold, 0, 148);
      ring(center, ice, 0.22, 129);
      impact(center, 0.28, { speed: 310, gravity: 92, drag: 1.2 });
      break;
    }
  }

  let elapsed = 0;
  return {
    id,
    frame(dt: number) {
      const prev = elapsed;
      elapsed += dt;
      const t = cue.kind === 'died' ? impactProgress(elapsed, duration) : unit(elapsed / duration);
      const delta =
        cue.kind === 'died' ? (t - impactProgress(prev, duration)) * (duration - 0.05) : dt;
      if (particles.length) particles = stepParticles(particles, delta);
      for (const update of frames) update(t);
      for (let i = 0; i < pool.length; i++) {
        const sprite = pool[i]!;
        const p = particles[i];
        sprite.visible = !!p;
        if (!p) continue;
        sprite.position.copyFrom(p);
        sprite.rotation = Math.atan2(p.vy, p.vx);
        sprite.tint = i % 4 ? color : gold;
        const width = mist ? 58 : 10 * p.scale + 2;
        sprite.setSize(width * stretch, width);
        sprite.alpha = p.alpha * (mist ? 0.35 : 1);
      }
    },
  };
}
