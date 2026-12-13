import { logger } from '@/lib/logger';

export const SOUND_CATALOG = {
  'dice-start': '/sfx/dice-start.mp3',
  'dice-land': '/sfx/dice-land.mp3',
  victory: '/sfx/victory.mp3',
  defeat: '/sfx/defeat.mp3',
} as const;

// 每行是一层共振或摩擦声，起点相对同一次动作，单位为秒、赫兹和线性振幅。
type Layer = readonly [
  source: 'tone' | 'bandpass' | 'lowpass' | 'highpass',
  offset: number,
  duration: number,
  peak: number,
  hz: number,
  endHz?: number,
  attack?: number,
];
const SYNTH_SOUNDS = {
  'card-draw': [
    ['bandpass', 0, 0.16, 0.38, 1450, 6200, 0.045],
    ['highpass', 0.085, 0.035, 0.065, 6300, 4200],
    ['tone', 0.087, 0.032, 0.024, 2840, 2150],
  ],
  'card-play': [
    ['bandpass', 0, 0.11, 0.32, 4800, 1100, 0.024],
    ['lowpass', 0.063, 0.08, 0.43, 3800, 390],
    ['tone', 0.064, 0.14, 0.2, 196, 92],
    ['tone', 0.064, 0.075, 0.075, 412, 310],
  ],
  'heart-lock': [
    ['tone', 0, 0.38, 0.12, 935],
    ['tone', 0, 0.23, 0.075, 2332],
    ['tone', 0.008, 0.14, 0.045, 3980],
    ['highpass', 0, 0.075, 0.14, 4400, 7900],
    ['bandpass', 0.043, 0.06, 0.12, 6800, 2800],
  ],
  'vault-open': [
    ['lowpass', 0, 0.085, 0.55, 2500, 290],
    ['tone', 0, 0.17, 0.17, 184, 96],
    ['bandpass', 0.082, 0.058, 0.27, 2700, 880],
    ['tone', 0.095, 0.86, 0.12, 261.63, 261.63, 0.021],
    ['tone', 0.114, 0.78, 0.09, 329.63, 329.63, 0.024],
    ['tone', 0.13, 0.75, 0.08, 392, 392, 0.027],
    ['tone', 0.13, 0.42, 0.04, 784],
  ],
  'player-died': [
    ['tone', 0, 0.53, 0.36, 119, 36],
    ['tone', 0, 0.32, 0.12, 238, 72],
    ['lowpass', 0, 0.32, 0.52, 3900, 165],
  ],
  'turn-start': [
    ['tone', 0, 0.37, 0.125, 440],
    ['tone', 0, 0.19, 0.048, 880],
    ['tone', 0, 0.11, 0.025, 1758],
    ['tone', 0.135, 0.52, 0.11, 587],
    ['tone', 0.135, 0.25, 0.04, 1174],
    ['tone', 0.135, 0.12, 0.022, 2345],
  ],
  'response-alert': [
    ['tone', 0, 0.16, 0.11, 523, 508, 0.012],
    ['tone', 0, 0.11, 0.034, 1046],
    ['tone', 0.17, 0.22, 0.1, 466, 452, 0.012],
    ['tone', 0.17, 0.14, 0.03, 932],
  ],
} as const satisfies Record<string, readonly Layer[]>;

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

export function perceptualGain(volume: number): number {
  const v = clampVolume(volume);
  return v * v;
}

export function pitchRatioForVariation(seed: number, semitones = 0.85): number {
  return 2 ** ((Math.max(-1, Math.min(1, seed)) * semitones) / 12);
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

  private bus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;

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

  private playFoley(key: SynthKey, volume: number): void {
    const context = this.prepareSynthesis();
    if (context?.state !== 'running') return;
    const layers: readonly Layer[] = SYNTH_SOUNDS[key];
    const fullMix = typeof context.createDynamicsCompressor === 'function';
    if (fullMix && !this.bus) {
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -9;
      compressor.knee.value = 5;
      compressor.ratio.value = 12;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.16;
      const bus = context.createGain();
      bus.connect(compressor);
      compressor.connect(context.destination);
      this.compressor = compressor;
      this.bus = bus;
    }
    if (this.bus) this.bus.gain.value = perceptualGain(volume);
    // 每次动作整体微调，保留各泛音之间的音程和通知音的固定音高。
    const ratio =
      key === 'turn-start' || key === 'response-alert'
        ? 1
        : pitchRatioForVariation(Math.random() * 2 - 1);
    const now = context.currentTime;
    for (const [kind, offset, duration, peak, hz, endHz = hz, attack = 0.003] of layers) {
      // 不具备完整混音能力时只保留首个共振音，沿用线性包络。
      if (!fullMix && kind !== 'tone') continue;
      const start = now + offset;
      const end = start + duration;
      const envelope = context.createGain();
      let source: AudioBufferSourceNode | OscillatorNode;
      let filter: BiquadFilterNode | undefined;
      if (kind === 'tone') {
        const tone = context.createOscillator();
        tone.frequency.value = hz * ratio;
        if (fullMix && hz !== endHz) {
          tone.frequency.setValueAtTime(hz * ratio, start);
          tone.frequency.exponentialRampToValueAtTime(endHz * ratio, end);
        }
        tone.connect(envelope);
        source = tone;
      } else {
        if (!this.noise) {
          this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
          const samples = this.noise.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        const noise = context.createBufferSource();
        noise.buffer = this.noise;
        filter = context.createBiquadFilter();
        filter.type = kind;
        filter.frequency.setValueAtTime(hz * ratio, start);
        filter.frequency.exponentialRampToValueAtTime(endHz * ratio, end);
        noise.connect(filter);
        filter.connect(envelope);
        source = noise;
      }
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(fullMix ? peak : peak * volume, start + attack);
      if (fullMix) envelope.gain.exponentialRampToValueAtTime(0.0001, end - 0.003);
      envelope.gain.linearRampToValueAtTime(0, end);
      envelope.connect(this.bus ?? context.destination);
      source.onended = () => {
        source.disconnect();
        filter?.disconnect();
        envelope.disconnect();
      };
      if (filter) (source as AudioBufferSourceNode).start(start, Math.random() * 0.6);
      else source.start(start);
      source.stop(end);
      if (!fullMix) break;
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
        this.playFoley(key, volume);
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
    this.bus?.disconnect();
    this.compressor?.disconnect();
    this.bus = null;
    this.compressor = null;
    this.noise = null;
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
