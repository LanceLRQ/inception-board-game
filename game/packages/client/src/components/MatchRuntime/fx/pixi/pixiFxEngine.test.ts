// @vitest-environment jsdom
import { beforeAll, beforeEach, afterEach, expect, it, vi } from 'vitest';
import type { Application } from 'pixi.js';
import { getCardImageUrl } from '../../../../lib/cardImages';
import { CUE_DURATION_MS, type FxCue } from '../cues';
import type { PixiFxEngine } from './pixiFxEngine';

let pixi: typeof import('pixi.js');
let mount: typeof import('./pixiFxEngine').mountPixiFx;
let app: Application;
let tick: (time: { deltaMS: number }) => void;
let host: HTMLElement;
let board: HTMLElement;
let dispose: () => void;
const ready = vi.fn<(engine: PixiFxEngine | null) => void>();
const destroy = vi.fn();
const destroyAccessibility = vi.fn();
const loseContext = vi.fn();
const table = {
  primary: '120 192 200',
  secondary: '240 150 70',
  viewerSeat: 'a',
  master: 'a',
  portraits: new Map([['b', 'portrait.webp']]),
};

beforeAll(async () => {
  // 只替换画布与应用启动，容器、遮罩、精灵、图形、滤镜均使用实际 Pixi 对象。
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  pixi = await import('pixi.js');
  mount = (await import('./pixiFxEngine')).mountPixiFx;
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML =
    '<main class="ms-tabletop-runtime"><div class="tabletop-board-body"></div><div id="host"></div></main>';
  host = document.getElementById('host')!;
  board = document.querySelector('.tabletop-board-body')!;
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(
    HTMLCanvasElement.prototype as { getContext(type: string): unknown },
    'getContext',
  ).mockImplementation((type) => {
    if (type === 'webgl2')
      return {
        isContextLost: () => false,
        getExtension: () => ({ loseContext }),
      };
    if (type === '2d')
      return {
        createRadialGradient: () => ({ addColorStop: vi.fn() }),
        fillRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        fill: vi.fn(),
      };
    return null;
  });
  vi.spyOn(pixi.Application.prototype, 'init').mockImplementation(async function (
    this: Application,
    options,
  ) {
    app = Object.assign(this, {
      renderer: {
        type: pixi.RendererType.WEBGL,
        screen: new pixi.Rectangle(0, 0, 1024, 768),
        canvas: options?.canvas,
        render: vi.fn(),
        accessibility: { destroy: destroyAccessibility },
      },
      ticker: {
        add: (fn: typeof tick) => {
          tick = fn;
        },
      },
      start: vi.fn(),
      stop: vi.fn(),
    });
  });
  vi.spyOn(pixi.Application.prototype, 'destroy').mockImplementation(function (this: Application) {
    destroy();
    this.stage.destroy({ children: true });
    this.canvas.remove();
  });
  vi.spyOn(pixi.Assets, 'load').mockRejectedValue(new Error('offline'));
});
afterEach(() => {
  dispose();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

it('初始化尚未结束就卸载时销毁应用且不挂载画布', async () => {
  dispose = mount(host, 'high', ready);
  dispose();
  await Promise.resolve();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(ready).not.toHaveBeenCalled();
  expect(host.childElementCount).toBe(0);
  dispose = () => {};
});

it('缺少 WebGL 时不初始化 Pixi', async () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(null);
  dispose = mount(host, 'high', ready);
  await Promise.resolve();
  expect(pixi.Application.prototype.init).not.toHaveBeenCalled();
  expect(ready).not.toHaveBeenCalled();
});

it('初始化失败时释放探测上下文，继续走 DOM 路径', async () => {
  vi.mocked(pixi.Application.prototype.init).mockRejectedValue(new Error('unavailable'));
  dispose = mount(host, 'high', ready);
  await Promise.resolve();
  expect(loseContext).toHaveBeenCalledOnce();
  expect(ready).not.toHaveBeenCalled();
});

it('标准画质空闲停机，命中时震动，丢失上下文回落后可恢复', async () => {
  dispose = mount(host, 'standard', ready);
  await Promise.resolve();
  const engine = ready.mock.calls[0]![0]!;
  expect(destroyAccessibility).toHaveBeenCalledOnce();
  expect(app.start).not.toHaveBeenCalled();
  const playing = { id: 1, durationMs: 900, cue: { kind: 'died', player: 'b', layer: 2 } as const };
  engine.update(playing, table);
  expect(app.start).toHaveBeenCalledOnce();
  tick({ deltaMS: 220 });
  expect(board.hasAttribute('data-fx-shaking')).toBe(true);
  expect(app.stage.filters).toHaveLength(1);
  app.canvas.dispatchEvent(new Event('webglcontextlost'));
  expect(ready).toHaveBeenLastCalledWith(null);
  expect(board.style.getPropertyValue('--fx-shake-x')).toBe('');
  app.canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(ready).toHaveBeenLastCalledWith(engine);
  engine.update(playing, table);
  vi.mocked(app.stop).mockClear();
  engine.update(null, table);
  expect(app.stop).toHaveBeenCalledOnce();
  expect(app.stage.filters).toBeNull();
});

it('高画质环境光响应换色，后台暂停且恢复前台后唤醒', async () => {
  dispose = mount(host, 'high', ready);
  await Promise.resolve();
  const engine = ready.mock.calls[0]![0]!;
  engine.update(null, table);
  tick({ deltaMS: 40 });
  const sky = app.stage.children[0]!.children[0]!;
  const uniforms = sky.filters![0]!.resources.fx.uniforms;
  expect(uniforms.uPrimary[0]).toBeCloseTo(120 / 255);
  engine.update(null, { ...table, primary: '255 120 100' });
  expect(uniforms.uPrimary[0]).toBe(1);
  const hidden = vi.spyOn(document, 'hidden', 'get');
  hidden.mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(app.stop).toHaveBeenCalled();
  vi.mocked(app.start).mockClear();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(app.start).toHaveBeenCalledOnce();
});

it('所有动作可连续播放，复用粒子池且不加载被隐藏的牌面', async () => {
  dispose = mount(host, 'standard', ready);
  await Promise.resolve();
  const engine = ready.mock.calls[0]![0]!;
  const pool = [...app.stage.children[3]!.children];
  const cues: FxCue[] = [
    { kind: 'draw', player: 'b', cards: null, count: 2 },
    { kind: 'transfer', from: 'a', to: 'b', cards: null, count: 2 },
    { kind: 'peek', layer: 2, player: 'b' },
    { kind: 'bribe', player: 'b' },
    { kind: 'discard', player: null, cards: ['action_kick'] },
    { kind: 'play', player: 'a', card: 'action_shoot', target: 'b' },
    { kind: 'move', player: 'b', from: 1, to: 2 },
    { kind: 'lock', layer: 2, from: 1, to: 0 },
    { kind: 'vault', layer: 2, content: 'coin' },
    { kind: 'vault', layer: 3, content: 'secret' },
    { kind: 'died', player: 'b', layer: 1 },
    { kind: 'revived', player: 'b', layer: 3 },
    { kind: 'dice', by: null, target: null, purpose: 'shoot', rolls: [] },
  ];
  for (const [id, cue] of cues.entries()) {
    if (id === 4) {
      const urls = vi.mocked(pixi.Assets.load).mock.calls.map(([url]) => url);
      expect(urls).toEqual([
        ...Array(4).fill(getCardImageUrl('action_back')),
        getCardImageUrl('bribe_back'),
      ]);
      vi.mocked(pixi.Assets.load as (src: string) => Promise<unknown>).mockResolvedValue(
        pixi.Texture.WHITE,
      );
    }
    const durationMs = CUE_DURATION_MS[cue.kind];
    engine.update({ id, cue, durationMs }, table);
    await Promise.resolve();
    for (let step = 0; step < 40; step++) tick({ deltaMS: durationMs / 40 });
    expect(board.hasAttribute('data-fx-shaking')).toBe(false);
    expect(app.stage.children[3]!.children[0]).toBe(pool[0]);
  }
  engine.update(null, table);
  expect(pixi.Assets.load).toHaveBeenCalledWith('portrait.webp');
  expect(pool.every((sprite) => !sprite.visible)).toBe(true);
  expect(app.stage.children.map((layer) => layer.children.length)).toEqual([0, 0, 0, 22, 0]);
});
