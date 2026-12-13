import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  AudioManager,
  SOUND_CATALOG,
  clampVolume,
  computeEffectiveVolume,
  perceptualGain,
  pitchRatioForVariation,
  shouldPlay,
} from './audio.js';

describe('clampVolume', () => {
  it('clamps values into [0, 1]', () => {
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(0.5)).toBe(0.5);
    expect(clampVolume(1)).toBe(1);
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume(5)).toBe(1);
  });

  it('treats NaN as 0', () => {
    expect(clampVolume(NaN)).toBe(0);
  });
});

describe('computeEffectiveVolume', () => {
  it('is 0 when muted regardless of volume', () => {
    expect(computeEffectiveVolume({ volume: 0.8, muted: true })).toBe(0);
  });

  it('is clamped volume when not muted', () => {
    expect(computeEffectiveVolume({ volume: 0.8, muted: false })).toBe(0.8);
    expect(computeEffectiveVolume({ volume: 2, muted: false })).toBe(1);
  });
});

describe('shouldPlay', () => {
  it('is false when muted', () => {
    expect(shouldPlay({ volume: 0.8, muted: true })).toBe(false);
  });

  it('is false when volume is 0', () => {
    expect(shouldPlay({ volume: 0, muted: false })).toBe(false);
  });

  it('is true when volume > 0 and not muted', () => {
    expect(shouldPlay({ volume: 0.5, muted: false })).toBe(true);
  });
});

describe('SOUND_CATALOG', () => {
  it('includes all 4 required keys with /sfx/ paths', () => {
    expect(SOUND_CATALOG['dice-start']).toBe('/sfx/dice-start.mp3');
    expect(SOUND_CATALOG['dice-land']).toBe('/sfx/dice-land.mp3');
    expect(SOUND_CATALOG.victory).toBe('/sfx/victory.mp3');
    expect(SOUND_CATALOG.defeat).toBe('/sfx/defeat.mp3');
  });
});

// --- AudioManager ---

interface FakeAudio {
  src: string;
  volume: number;
  currentTime: number;
  preload: string;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}

function makeFakeAudioFactory(opts: { playShouldReject?: boolean } = {}) {
  const created: FakeAudio[] = [];
  const factory = (url: string): HTMLAudioElement => {
    const el: FakeAudio = {
      src: url,
      volume: 1,
      currentTime: 0,
      preload: '',
      play: vi.fn(() =>
        opts.playShouldReject ? Promise.reject(new Error('no gesture')) : Promise.resolve(),
      ),
      pause: vi.fn(),
    };
    created.push(el);
    return el as unknown as HTMLAudioElement;
  };
  return { factory, created };
}

describe('AudioManager', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is a no-op when muted', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-start', { volume: 1, muted: true });
    expect(created.length).toBe(0);
  });

  it('is a no-op when volume is 0', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-land', { volume: 0, muted: false });
    expect(created.length).toBe(0);
  });

  it('lazy-creates HTMLAudioElement on first play', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-start', { volume: 0.8, muted: false });
    expect(created.length).toBe(1);
    expect(created[0]!.src).toBe('/sfx/dice-start.mp3');
    expect(created[0]!.volume).toBeCloseTo(0.8);
    expect(created[0]!.play).toHaveBeenCalledTimes(1);
  });

  it('reuses cached element on subsequent plays of the same key', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-start', { volume: 1, muted: false });
    m.play('dice-start', { volume: 0.5, muted: false });
    expect(created.length).toBe(1);
    expect(created[0]!.play).toHaveBeenCalledTimes(2);
    // 第二次播应该已设成 0.5
    expect(created[0]!.volume).toBeCloseTo(0.5);
  });

  it('rewinds currentTime to 0 before each play (supports rapid re-play)', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-start', { volume: 1, muted: false });
    created[0]!.currentTime = 0.15;
    m.play('dice-start', { volume: 1, muted: false });
    expect(created[0]!.currentTime).toBe(0);
  });

  it('does not throw when play() rejects (browser autoplay policy)', async () => {
    const warn = vi.fn();
    const { factory, created } = makeFakeAudioFactory({ playShouldReject: true });
    const m = new AudioManager({ factory, warn });
    expect(() => m.play('victory', { volume: 1, muted: false })).not.toThrow();
    // 等 microtask queue
    await new Promise((r) => setTimeout(r, 0));
    expect(created[0]!.play).toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it('dispose() clears cache and pauses elements', () => {
    const { factory, created } = makeFakeAudioFactory();
    const m = new AudioManager({ factory });
    m.play('dice-start', { volume: 1, muted: false });
    m.play('victory', { volume: 1, muted: false });
    expect(m.cachedKeys.length).toBe(2);
    m.dispose();
    expect(m.cachedKeys.length).toBe(0);
    expect(created[0]!.pause).toHaveBeenCalled();
    expect(created[1]!.pause).toHaveBeenCalled();
  });

  it('合成音效在没有 AudioContext 时静默降级，无需加载 MP3', () => {
    vi.stubGlobal('AudioContext', undefined);
    const warn = vi.fn();
    const { factory, created } = makeFakeAudioFactory();
    const manager = new AudioManager({ factory, warn });
    expect(() => manager.play('heart-lock', { volume: 0.7, muted: false })).not.toThrow();
    expect(created).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('合成音效共用一个上下文，并随音量与静音控制衰减和停止创建', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const ramp = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    const mockContext = vi.fn(function () {
      return {
        state: 'running',
        currentTime: 2,
        destination: {},
        createOscillator: () => ({ frequency: { value: 0 }, connect: vi.fn(), start, stop }),
        createGain: () => ({
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: ramp },
          connect: vi.fn(),
        }),
        close,
      };
    });
    vi.stubGlobal('AudioContext', mockContext);
    const manager = new AudioManager();
    manager.play('heart-lock', { volume: 1, muted: true });
    manager.play('heart-lock', { volume: 0, muted: false });
    expect(mockContext).not.toHaveBeenCalled();
    manager.play('heart-lock', { volume: 0.75, muted: false });
    manager.play('heart-lock', { volume: 0.25, muted: false });
    expect(mockContext).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(ramp.mock.calls[0]?.[0]).toBeCloseTo(ramp.mock.calls[2]![0] * 3);
    manager.dispose();
    expect(close).toHaveBeenCalledOnce();
  });

  it('浏览器拒绝恢复合成音效时静默降级', async () => {
    const resume = vi.fn().mockRejectedValue(new Error('autoplay blocked'));
    const createOscillator = vi.fn();
    vi.stubGlobal('AudioContext', function () {
      return { state: 'suspended', resume, createOscillator };
    });
    const warn = vi.fn();
    const manager = new AudioManager({ warn });
    expect(() => manager.play('turn-start', { volume: 1, muted: false })).not.toThrow();
    await Promise.resolve();
    expect(resume).toHaveBeenCalledOnce();
    expect(createOscillator).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('拟音混音', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('按平方曲线映射并限制增益', () => {
    expect([NaN, -1, 0, 0.25, 0.5, 1, 2].map(perceptualGain)).toEqual([
      0, 0, 0, 0.0625, 0.25, 1, 1,
    ]);
  });

  it('音高微调在半音域内对称并限制种子范围', () => {
    expect(pitchRatioForVariation(0)).toBe(1);
    expect(pitchRatioForVariation(1)).toBeCloseTo(1.05, 2);
    expect(pitchRatioForVariation(-1) * pitchRatioForVariation(1)).toBeCloseTo(1, 9);
    expect(pitchRatioForVariation(2, 12)).toBe(2);
    expect(pitchRatioForVariation(-2, 12)).toBe(0.5);
  });

  function mixer() {
    const param = () => ({
      value: 0,
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    });
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const voice = () => ({
      ...node(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    });
    const compressor = {
      ...node(),
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    };
    const context = {
      state: 'running',
      currentTime: 1,
      sampleRate: 44100,
      destination: {},
      createDynamicsCompressor: vi.fn(() => compressor),
      createGain: vi.fn(() => ({ ...node(), gain: param() })),
      createOscillator: vi.fn(() => ({ ...voice(), frequency: param() })),
      createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(44100) })),
      createBufferSource: vi.fn(voice),
      createBiquadFilter: vi.fn(() => ({ ...node(), frequency: param(), type: '' })),
      close: vi.fn().mockResolvedValue(undefined),
    };
    vi.stubGlobal('AudioContext', function () {
      return context;
    });
    return { manager: new AudioManager(), context, compressor };
  }

  it('抽牌与拍牌共用噪声、感知增益总线和压缩器，释放时断开总线', () => {
    const { manager, context, compressor } = mixer();
    manager.play('card-draw', { muted: false, volume: 0.5 });
    const bus = context.createGain.mock.results[0]!.value;
    expect(bus.gain.value).toBe(0.25);
    manager.play('card-play', { muted: false, volume: 0.75 });
    expect(bus.gain.value).toBe(0.5625);
    expect(bus.connect).toHaveBeenCalledWith(compressor);
    expect(compressor.connect).toHaveBeenCalledWith(context.destination);
    expect(compressor.ratio.value).toBeGreaterThan(1);
    expect(context.createDynamicsCompressor).toHaveBeenCalledOnce();
    expect(context.createBuffer).toHaveBeenCalledOnce();
    expect(context.createBiquadFilter.mock.results.map(({ value }) => value.type)).toEqual([
      'bandpass',
      'highpass',
      'bandpass',
      'lowpass',
    ]);
    for (const { value } of context.createGain.mock.results.slice(1)) {
      expect(value.connect).toHaveBeenCalledWith(bus);
    }
    manager.dispose();
    expect(bus.disconnect).toHaveBeenCalledOnce();
    expect(compressor.disconnect).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it.each([
    ['card-draw', 1, 2],
    ['card-play', 2, 2],
    ['heart-lock', 3, 2],
    ['vault-open', 5, 2],
    ['player-died', 2, 1],
    ['turn-start', 6, 0],
    ['response-alert', 4, 0],
  ] as const)('%s 的各层按时启停并断开全部临时节点', (key, tones, noises) => {
    const { manager, context } = mixer();
    manager.play(key, { volume: 1, muted: false });
    const oscillators = context.createOscillator.mock.results;
    const buffers = context.createBufferSource.mock.results;
    expect(oscillators).toHaveLength(tones);
    expect(buffers).toHaveLength(noises);
    expect(context.createBiquadFilter).toHaveBeenCalledTimes(noises);
    for (const { value } of [...oscillators, ...buffers]) {
      expect(value.start).toHaveBeenCalledOnce();
      expect(value.stop.mock.calls[0][0]).toBeGreaterThan(value.start.mock.calls[0][0]);
      value.onended();
      expect(value.disconnect).toHaveBeenCalledOnce();
    }
    for (const { value } of context.createBiquadFilter.mock.results) {
      expect(value.frequency.exponentialRampToValueAtTime).toHaveBeenCalledOnce();
      expect(value.disconnect).toHaveBeenCalledOnce();
    }
    for (const { value } of context.createGain.mock.results.slice(1)) {
      expect(value.gain.exponentialRampToValueAtTime).toHaveBeenCalledOnce();
      expect(value.disconnect).toHaveBeenCalledOnce();
    }
    manager.dispose();
  });
});
