import { create } from 'zustand';

export type GraphicsQuality = 'high' | 'standard';
const STORAGE_KEY = 'icgame-graphics';

export function defaultGraphicsQuality(width: number, finePointer: boolean): GraphicsQuality {
  return width >= 1024 && finePointer ? 'high' : 'standard';
}

export function parseGraphicsQuality(value: unknown, fallback: GraphicsQuality): GraphicsQuality {
  return value === 'high' || value === 'standard' ? value : fallback;
}

function initialQuality() {
  if (typeof window === 'undefined') return 'standard';
  const fallback = defaultGraphicsQuality(
    window.innerWidth,
    !!window.matchMedia?.('(pointer: fine)').matches,
  );
  try {
    return parseGraphicsQuality(window.localStorage.getItem(STORAGE_KEY), fallback);
  } catch {
    return fallback;
  }
}

export const useGraphicsStore = create<{
  quality: GraphicsQuality;
  setQuality: (quality: GraphicsQuality) => void;
}>((set) => ({
  quality: initialQuality(),
  setQuality(quality) {
    set({ quality });
    try {
      window.localStorage.setItem(STORAGE_KEY, quality);
    } catch {
      // 隐私模式下仍保留本次会话的选择。
    }
  },
}));
