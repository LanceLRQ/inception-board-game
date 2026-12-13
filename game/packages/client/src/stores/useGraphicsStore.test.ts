import { afterEach, expect, it, vi } from 'vitest';
import { defaultGraphicsQuality, parseGraphicsQuality } from './useGraphicsStore';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('只有宽屏且主指针精细时默认高画质', () => {
  expect(defaultGraphicsQuality(1024, true)).toBe('high');
  expect(defaultGraphicsQuality(1023, true)).toBe('standard');
  expect(defaultGraphicsQuality(1280, false)).toBe('standard');
  expect(defaultGraphicsQuality(390, false)).toBe('standard');
});

it('只接受两种画质，坏值回落到设备默认值', () => {
  expect(parseGraphicsQuality('high', 'standard')).toBe('high');
  expect(parseGraphicsQuality('standard', 'high')).toBe('standard');
  for (const value of [null, undefined, '', 'auto', {}, 1]) {
    expect(parseGraphicsQuality(value, 'high')).toBe('high');
  }
});

it('读写独立存储键', async () => {
  const localStorage = { getItem: vi.fn(() => 'high'), setItem: vi.fn() };
  vi.stubGlobal('window', { innerWidth: 390, localStorage });
  const { useGraphicsStore } = await import('./useGraphicsStore');
  expect(localStorage.getItem).toHaveBeenCalledWith('icgame-graphics');
  expect(useGraphicsStore.getState().quality).toBe('high');
  useGraphicsStore.getState().setQuality('standard');
  expect(localStorage.setItem).toHaveBeenCalledWith('icgame-graphics', 'standard');
});

it('浏览器拒绝访问存储时仍可切换', async () => {
  vi.stubGlobal('window', {
    innerWidth: 1440,
    matchMedia: () => ({ matches: true }),
    get localStorage() {
      throw new Error('denied');
    },
  });
  const { useGraphicsStore } = await import('./useGraphicsStore');
  expect(useGraphicsStore.getState().quality).toBe('high');
  useGraphicsStore.getState().setQuality('standard');
  expect(useGraphicsStore.getState().quality).toBe('standard');
});
