import { logger } from '@/lib/logger';

export const SOUND_CATALOG = {
  'dice-start': '/sfx/dice-start.mp3',
  'dice-land': '/sfx/dice-land.mp3',
  victory: '/sfx/victory.mp3',
  defeat: '/sfx/defeat.mp3',
} as const;

type Tone = readonly [wave: OscillatorType, hz: number, seconds: number, peak: number];
const SYNTH_SOUNDS = {
  'turn-start': [
    ['sine', 440, 0.11, 0.12],
    ['sine', 587, 0.18, 0.1],
  ],
  'card-draw': [['triangle', 330, 0.065, 0.07]],
  'card-play': [
    ['triangle', 175, 0.055, 0.15],
    ['sine', 100, 0.05, 0.09],
  ],
  'heart-lock': [['triangle', 294, 0.13, 0.12]],
  'vault-open': [
    ['sine', 392, 0.09, 0.12],
    ['sine', 523, 0.09, 0.12],
    ['sine', 659, 0.22, 0.11],
  ],
  'response-alert': [
    ['sine', 523, 0.095, 0.1],
    ['sine', 466, 0.13, 0.09],
  ],
  'player-died': [
    ['triangle', 123, 0.12, 0.15],
    ['triangle', 82, 0.23, 0.12],
  ],
} as const satisfies Record<string, readonly Tone[]>;

type SampleKey = keyof typeof SOUND_CATALOG;
type SynthKey = keyof typeof SYNTH_SOUNDS;
export type SoundKey = SampleKey | SynthKey;

function isSynthKey(key: SoundKey): key is SynthKey {
  return Object.hasOwn(SYNTH_SOUNDS, key);
}

/** 把输入音量 clamp 到 [0, 1] */
export function clampVolume(v: number): number {
  if (Number.isNaN(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

/** 有效音量：mute 时返回 0，否则返回 clamp 后的 volume */
export function computeEffectiveVolume(opts: {
  readonly volume: number;
  readonly muted: boolean;
}): number {
  if (opts.muted) return 0;
  return clampVolume(opts.volume);
}

/** 有效音量 > 0 才需要真正播放 */
export function shouldPlay(opts: { readonly volume: number; readonly muted: boolean }): boolean {
  return computeEffectiveVolume(opts) > 0;
}

// === 副作用类 ===

/** 工厂：默认造 HTMLAudioElement；测试时可注入桩 */
export type AudioFactory = (url: string) => HTMLAudioElement;

const defaultFactory: AudioFactory = (url) => {
  const el = new Audio(url);
  el.preload = 'auto';
  return el;
};

export class AudioManager {
  private readonly cache = new Map<SampleKey, HTMLAudioElement>();
  private readonly factory: AudioFactory;
  private readonly warnFn: (msg: string, err?: unknown) => void;
  private context: AudioContext | null = null;

  constructor(
    opts: {
      readonly factory?: AudioFactory;
      readonly warn?: (msg: string, err?: unknown) => void;
    } = {},
  ) {
    this.factory = opts.factory ?? defaultFactory;
    this.warnFn = opts.warn ?? ((msg, err) => logger.warn('audio', msg, err));
  }

  /** 懒加载：返回缓存实例；首次会构造 */
  getElement(key: SampleKey): HTMLAudioElement {
    let el = this.cache.get(key);
    if (!el) {
      el = this.factory(SOUND_CATALOG[key]);
      this.cache.set(key, el);
    }
    return el;
  }

  /** 可在真实点击或按键时唤醒音频；仅在上下文可用时合成。 */
  prepareSynthesis(): AudioContext | null {
    if (
      typeof AudioContext !== 'function' ||
      globalThis.navigator?.userActivation?.hasBeenActive === false
    ) {
      return null;
    }
    try {
      const context = (this.context ??= new AudioContext());
      if (context.state !== 'running' && context.state !== 'closed') {
        void context.resume().catch(() => {});
      }
      return context;
    } catch {
      return null;
    }
  }

  private playTones(tones: readonly Tone[], volume: number): void {
    const context = this.prepareSynthesis();
    // 未获播放权限时跳过当前节拍，恢复后从新的事件开始。
    if (context?.state !== 'running') return;
    let start = context.currentTime;
    for (const [wave, hz, seconds, peak] of tones) {
      const end = start + seconds;
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      oscillator.type = wave;
      oscillator.frequency.value = hz;
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(peak * volume, start + 0.008);
      envelope.gain.linearRampToValueAtTime(0, end);
      oscillator.connect(envelope);
      envelope.connect(context.destination);
      oscillator.onended = () => {
        oscillator.disconnect();
        envelope.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(end);
      start = end;
    }
  }

  /**
   * 播放指定 key 的音效。
   * 若 muted 或 volume=0 则 no-op；
   * 录制音效失败时记日志，合成音效不可用时静默跳过。
   */
  play(key: SoundKey, opts: { readonly volume: number; readonly muted: boolean }): void {
    const volume = computeEffectiveVolume(opts);
    if (volume === 0) return;
    if (isSynthKey(key)) {
      try {
        this.playTones(SYNTH_SOUNDS[key], volume);
      } catch {
        /* 合成音效不可用时静默。 */
      }
      return;
    }
    try {
      const el = this.getElement(key);
      el.volume = volume;
      // 重新从头播放（支持快速连点）
      el.currentTime = 0;
      const p = el.play();
      if (p && typeof (p as Promise<void>).catch === 'function') {
        (p as Promise<void>).catch((err) => this.warnFn(`play ${key} failed`, err));
      }
    } catch (err) {
      this.warnFn(`play ${key} threw`, err);
    }
  }

  /** 单元测试/卸载用：释放音频元素和合成上下文 */
  dispose(): void {
    for (const el of this.cache.values()) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    }
    this.cache.clear();
    if (this.context) void this.context.close().catch(() => {});
    this.context = null;
  }

  /** 只读：已缓存的 key 集合 */
  get cachedKeys(): readonly SampleKey[] {
    return [...this.cache.keys()];
  }
}

// 默认单例（浏览器环境下直接使用）
let singleton: AudioManager | null = null;
export function getAudioManager(): AudioManager {
  if (!singleton) singleton = new AudioManager();
  return singleton;
}
