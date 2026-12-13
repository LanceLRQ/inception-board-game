import type { GraphicsQuality } from '../../../../stores/useGraphicsStore';
import { cardCategoryOf } from '../../model/handDerive';
import type { FxCue } from '../cues';

export interface Point {
  x: number;
  y: number;
}
export const unit = (n: number) => Math.min(1, Math.max(0, n));
export const ease = (t: number) => unit(t) ** 2 * (3 - 2 * unit(t));

export function cardFlightControlPoint(from: Point, to: Point, liftPx: number) {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 2 * liftPx };
}

export function sampleQuadBezier(from: Point, control: Point, to: Point, t: number) {
  const b = unit(t);
  const a = 1 - b;
  const dx = a * (control.x - from.x) + b * (to.x - control.x);
  const dy = a * (control.y - from.y) + b * (to.y - control.y);
  return {
    x: a * a * from.x + 2 * a * b * control.x + b * b * to.x,
    y: a * a * from.y + 2 * a * b * control.y + b * b * to.y,
    angle: Math.atan2(dy, dx),
  };
}

export const FX_TIER_TABLE = {
  draw: { tier: 'small', particles: 6, trauma: 0 },
  discard: { tier: 'small', particles: 8, trauma: 0 },
  transfer: { tier: 'small', particles: 6, trauma: 0 },
  play: { tier: 'medium', particles: 14, trauma: 0 },
  move: { tier: 'medium', particles: 12, trauma: 0 },
  peek: { tier: 'medium', particles: 8, trauma: 0 },
  bribe: { tier: 'medium', particles: 12, trauma: 0 },
  lock: { tier: 'medium', particles: 16, trauma: 0.22 },
  died: { tier: 'large', particles: 40, trauma: 0.55 },
  vault: { tier: 'large', particles: 36, trauma: 0.36 },
  revived: { tier: 'large', particles: 32, trauma: 0.28 },
  dice: { tier: 'large', particles: 22, trauma: 0 },
} as const satisfies Record<
  FxCue['kind'],
  { tier: 'small' | 'medium' | 'large'; particles: number; trauma: number }
>;

export function qualityBudget(quality: GraphicsQuality) {
  return quality === 'high'
    ? { dprCap: 2, particleScale: 1, ambientDust: true, shockwave: true }
    : { dprCap: 1.5, particleScale: 0.55, ambientDust: false, shockwave: true };
}

export function feedback(cue: FxCue, scale: number) {
  const spec = FX_TIER_TABLE[cue.kind];
  return {
    particles: Math.round(spec.particles * scale),
    trauma: cue.kind === 'lock' && cue.to !== 0 ? 0 : spec.trauma,
  };
}

export const addTrauma = (current: number, amount: number) => unit(current + amount);
export const stepTrauma = (current: number, dt: number, decay = 1.25) =>
  unit(current - Math.max(0, dt) * decay);

export function computeTraumaShake(
  trauma: number,
  elapsedSec: number,
  maxOffsetPx: number,
  maxRollDeg: number,
) {
  if (trauma <= 0) return { x: 0, y: 0, rotDeg: 0 };
  const wave = (a: number, b: number) =>
    unit(trauma) ** 2 * (0.68 * Math.sin(elapsedSec * a) + 0.32 * Math.sin(elapsedSec * b));
  return {
    x: maxOffsetPx * wave(51, 87.3),
    y: maxOffsetPx * wave(69, 37.9),
    rotDeg: maxRollDeg * wave(33, 62.3),
  };
}

// 仅冻结演出时钟，队列、操作和震屏仍走真实时间。
export function impactProgress(seconds: number, duration: number) {
  const hit = (duration - 0.05) * 0.24;
  return unit((seconds - Math.min(0.05, Math.max(0, seconds - hit))) / (duration - 0.05));
}

export interface FxParticle extends Point {
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  life: number;
  age: number;
  scale: number;
  alpha: number;
}

// 黄金角分布，用种子错开连续两次爆发。汇聚时从终点反推初始位置。
export function spawnBurstParticles(
  origin: Point,
  count: number,
  seed: number,
  { speed = 160, gravity = 120, drag = 2, rise = 0, converge = false, lifetime = 0.65 } = {},
) {
  return Array.from({ length: count }, (_, i): FxParticle => {
    const angle = i * 2.399963 + seed;
    const size = 0.45 + ((i * 17 + seed) % 23) / 23;
    const life = lifetime * (0.68 + (i % 5) * 0.08);
    const vx = Math.cos(angle) * speed * size;
    const vy = Math.sin(angle) * speed * size - rise;
    const travel = converge ? life : 0;
    return {
      x: origin.x - vx * travel,
      y: origin.y - vy * travel,
      vx,
      vy,
      gravity: converge ? 0 : gravity,
      drag: converge ? 0 : drag,
      life,
      age: 0,
      scale: size,
      alpha: 1,
    };
  });
}

export function stepParticles(particles: readonly FxParticle[], dt: number): FxParticle[] {
  const next: FxParticle[] = [];
  for (const p of particles) {
    const age = p.age + dt;
    if (age >= p.life) continue;
    const damping = Math.exp(-p.drag * dt);
    const travel = p.drag ? (1 - damping) / p.drag : dt;
    const fall = p.drag ? (dt - travel) / p.drag : (dt * dt) / 2;
    const remaining = 1 - age / p.life;
    next.push({
      ...p,
      age,
      x: p.x + p.vx * travel,
      y: p.y + p.vy * travel + p.gravity * fall,
      vx: p.vx * damping,
      vy: p.vy * damping + p.gravity * travel,
      scale: (p.scale * (p.life - age)) / (p.life - p.age),
      alpha: remaining * remaining,
    });
  }
  return next;
}

/** 只在本次推送的相邻公开动作间连线，不从积压队列猜测目标。 */
export function deriveCueTarget(cue: FxCue, recentCues: readonly FxCue[]): string | null {
  if (cue.kind !== 'play' || cardCategoryOf(cue.card) !== 'attack') return null;
  const index = recentCues.indexOf(cue);
  const next = recentCues[index + 1];
  if (index < 0 || !next) return null;
  const target =
    next.kind === 'move' || next.kind === 'died'
      ? next.player
      : next.kind === 'dice' && (next.by === null || next.by === cue.player)
        ? next.target
        : null;
  return target !== cue.player ? target : null;
}

export function flightPose(from: Point, to: Point, t: number, lift: number) {
  const u = ease(t);
  const pos = sampleQuadBezier(from, cardFlightControlPoint(from, to, lift), to, u);
  const height = 4 * u * (1 - u);
  const bounce = t >= 1 ? 0 : Math.sin(Math.PI * unit((t - 0.78) / 0.22));
  return {
    ...pos,
    height,
    scale: 1 + height * 0.26 - bounce * 0.12,
    tilt: Math.sin(pos.angle) * 0.32 * height,
    flip: 1 - 0.88 * Math.sin(Math.PI * unit((t - 0.12) / 0.56)) ** 4,
  };
}

export function dustPose(index: number, seconds: number) {
  return {
    x: ((index * 0.618034) % 1) + 0.015 * Math.sin(seconds * 0.26 + index),
    y: 1 - ((index * 0.3827 + seconds * (0.009 + (index % 5) * 0.001)) % 1),
    alpha: 0.16 + 0.1 * Math.sin(seconds * 0.7 + index * 3),
  };
}
