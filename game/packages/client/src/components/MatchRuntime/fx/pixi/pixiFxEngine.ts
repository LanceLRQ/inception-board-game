import { Application, Container, RendererType, Sprite, Texture } from 'pixi.js';
import type { GraphicsQuality } from '../../../../stores/useGraphicsStore';
import type { PlayingCue } from '../fxQueue';
import { addTrauma, computeTraumaShake, dustPose, qualityBudget, stepTrauma } from './pixiFxMath';
import {
  createCardFoilFilter,
  createDreamAmbientFilter,
  createShockwaveFilter,
} from './pixiShaders';
import { createCueScene } from './pixiCue';

export interface TableVisuals {
  viewerSeat: string | null;
  master?: string;
  portraits: ReadonlyMap<string, string | undefined>;
  primary: string;
  secondary: string;
}

export interface PixiFxEngine {
  update(playing: PlayingCue | null, table: TableVisuals): void;
}

function particleTextures() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const light = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  light.addColorStop(0, 'white');
  light.addColorStop(0.16, 'white');
  light.addColorStop(0.48, '#ffffff48');
  light.addColorStop(1, '#ffffff00');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, 64, 64);
  const chip = document.createElement('canvas');
  chip.width = 48;
  chip.height = 16;
  const facet = chip.getContext('2d')!;
  facet.fillStyle = 'white';
  facet.beginPath();
  facet.moveTo(0, 9);
  facet.lineTo(35, 0);
  facet.lineTo(48, 8);
  facet.fill();
  facet.globalAlpha = 0.54;
  facet.lineTo(31, 16);
  facet.fill();
  return { glow: Texture.from(canvas), shard: Texture.from(chip) };
}

export function mountPixiFx(
  container: HTMLElement,
  quality: GraphicsQuality,
  onReady: (engine: PixiFxEngine | null) => void,
) {
  let disposed = false;
  let cleanup: (() => void) | undefined;
  const budget = qualityBudget(quality);

  async function init() {
    // 探测用的上下文直接交给 Pixi，避免多占一个 WebGL 上下文。
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, stencil: true });
    if (!context) return;
    const app = new Application();
    const resolution = Math.min(window.devicePixelRatio || 1, budget.dprCap);
    const release = () =>
      app.destroy({ removeView: true, releaseGlobalResources: true }, { children: true });
    try {
      await app.init({
        canvas,
        context,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution,
        resizeTo: container,
        preference: 'webgl',
        autoStart: false,
        eventMode: 'none',
        accessibilityOptions: { enabledByDefault: false, activateOnTab: false },
      });
    } catch {
      if (app.renderer) release();
      else context.getExtension('WEBGL_lose_context')?.loseContext();
      return;
    }
    if (disposed || app.renderer.type !== RendererType.WEBGL) {
      if (app.renderer.type !== RendererType.WEBGL)
        context.getExtension('WEBGL_lose_context')?.loseContext();
      release();
      return;
    }
    // 纯装饰性特效画布不需要移动端 1×1 读屏钩子按钮与全局 Tab 激活监听。
    (app.renderer as { accessibility?: { destroy?: () => void } }).accessibility?.destroy?.();
    cleanup = release;
    const ambientLayer = new Container();
    const beamLayer = new Container();
    const cardLayer = new Container();
    const particleLayer = new Container();
    const ringLayer = new Container();
    app.stage.addChild(ambientLayer, beamLayer, cardLayer, particleLayer, ringLayer);
    app.stage.filterArea = app.screen;
    canvas.style.pointerEvents = 'none';
    container.appendChild(canvas);

    const { glow, shard } = particleTextures();
    const shock = createShockwaveFilter();
    const foil = createCardFoilFilter();
    const ambient = budget.ambientDust ? createDreamAmbientFilter() : null;
    const sky = ambient ? ambientLayer.addChild(new Sprite(Texture.WHITE)) : null;
    if (sky && ambient) sky.filters = [ambient];
    const dots = Array.from({ length: ambient ? 24 : 0 }, (_, i) => {
      const dot = ambientLayer.addChild(new Sprite(glow));
      dot.anchor.set(0.5);
      dot.setSize(3 + (i % 5));
      return dot;
    });
    // 最大一档为 40 枚。按索引复用精灵，切换动作时只隐藏。
    const pool = Array.from({ length: Math.ceil(40 * budget.particleScale) }, () => {
      const sprite = particleLayer.addChild(new Sprite(glow));
      sprite.anchor.set(0.5);
      sprite.blendMode = 'add';
      sprite.visible = false;
      return sprite;
    });

    let scene: ReturnType<typeof createCueScene> | undefined;
    let lost = context.isContextLost();
    let trauma = 0;
    let board: HTMLElement | null = null;
    let seconds = 0;
    const runtime = container.closest('.ms-tabletop-runtime');
    function resetShake() {
      trauma = 0;
      if (!board) return;
      delete board.dataset.fxShaking;
      for (const name of ['x', 'y', 'rot']) board.style.removeProperty('--fx-shake-' + name);
      board = null;
    }
    function hit(amount: number) {
      if (!amount) return;
      trauma = addTrauma(trauma, amount);
      board = runtime?.querySelector<HTMLElement>('.tabletop-board-body') ?? null;
      if (board) board.dataset.fxShaking = '';
    }
    function clearCue() {
      scene = undefined;
      app.stage.filters = null;
      for (const layer of [beamLayer, cardLayer, ringLayer]) {
        for (const child of layer.removeChildren()) child.destroy({ children: true });
      }
      for (const particle of pool) particle.visible = false;
    }

    function syncTicker() {
      const active = !!scene || trauma > 0;
      app.ticker.maxFPS = active ? 60 : 24;
      if (document.hidden || lost || (!active && !ambient)) {
        app.stop();
      } else app.start();
    }
    const engine: PixiFxEngine = {
      update(playing, table) {
        if (disposed || lost) return;
        if (ambient) {
          const rgb = (value: string) => value.split(' ').map((n) => Number(n) / 255);
          const uniforms = ambient.resources.fx.uniforms;
          uniforms.uPrimary.set(rgb(table.primary));
          uniforms.uSecondary.set(rgb(table.secondary));
          for (const [i, dot] of dots.entries())
            dot.tint = i % 3 ? uniforms.uPrimary : uniforms.uSecondary;
        }
        if (scene?.id === playing?.id) return;
        clearCue();
        if (playing) {
          const splinters = playing.cue.kind === 'lock' || playing.cue.kind === 'died';
          pool.forEach((sprite, i) => {
            sprite.texture = splinters && i % 3 ? shard : glow;
          });
          scene = createCueScene(playing, table, {
            app,
            beamLayer,
            cardLayer,
            ringLayer,
            glow,
            pool,
            shock,
            foil,
            budget,
            hit,
          });
        } else if (!ambient && !lost && !document.hidden) app.render();
        syncTicker();
      },
    };
    app.ticker.add((ticker) => {
      const dt = ticker.deltaMS / 1000;
      seconds += dt;
      if (sky && ambient) {
        sky.setSize(app.screen.width, app.screen.height);
        ambient.resources.fx.uniforms.uTime = (seconds % (2 * Math.PI * 8)) / 8;
        dots.forEach((dot, i) => {
          const p = dustPose(i, seconds);
          dot.position.set(p.x * app.screen.width, p.y * app.screen.height);
          dot.alpha = p.alpha;
        });
      }
      scene?.frame(dt);
      if (trauma > 0) {
        const shake = computeTraumaShake(trauma, seconds, 19, 1.8);
        if (board) {
          board.style.setProperty('--fx-shake-x', shake.x + 'px');
          board.style.setProperty('--fx-shake-y', shake.y + 'px');
          board.style.setProperty('--fx-shake-rot', shake.rotDeg + 'deg');
        }
        trauma = stepTrauma(trauma, dt);
        if (!trauma) {
          resetShake();
          syncTicker();
        }
      }
    });

    function visibility() {
      if (document.hidden) resetShake();
      else if (!lost && !scene && !ambient) app.render();
      syncTicker();
    }
    function contextLost(event: Event) {
      event.preventDefault();
      lost = true;
      app.stop();
      resetShake();
      clearCue();
      canvas.hidden = true;
      onReady(null);
    }
    function contextRestored() {
      lost = false;
      canvas.hidden = false;
      onReady(engine);
      syncTicker();
    }
    document.addEventListener('visibilitychange', visibility);
    canvas.addEventListener('webglcontextlost', contextLost);
    canvas.addEventListener('webglcontextrestored', contextRestored);
    cleanup = () => {
      document.removeEventListener('visibilitychange', visibility);
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeEventListener('webglcontextrestored', contextRestored);
      resetShake();
      clearCue();
      ambient?.destroy();
      shock.destroy();
      foil.destroy();
      glow.destroy(true);
      shard.destroy(true);
      release();
    };
    if (!lost) onReady(engine);
    syncTicker();
  }

  void init().catch(() => {
    cleanup?.();
    cleanup = undefined;
    if (!disposed) onReady(null);
  });
  return () => {
    disposed = true;
    cleanup?.();
  };
}
