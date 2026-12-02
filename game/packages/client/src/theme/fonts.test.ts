import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadThemeFonts, resetThemeFontLoading, THEME_FONT_LOADERS } from './fonts';

beforeEach(() => {
  resetThemeFontLoading();
});

describe('loadThemeFonts', () => {
  it('没有自带字体的主题直接完成，不触发任何加载', async () => {
    await expect(loadThemeFonts('noir', undefined)).resolves.toBeUndefined();
    await expect(loadThemeFonts('matrix')).resolves.toBeUndefined();
  });

  it('带字体的主题触发一次加载；重复应用同一主题不重复加载', async () => {
    const loader = vi.fn().mockResolvedValue({});
    await loadThemeFonts('butterfly', loader);
    await loadThemeFonts('butterfly', loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('并发的两次调用共用同一次加载', async () => {
    let release!: () => void;
    const loader = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const a = loadThemeFonts('butterfly', loader);
    const b = loadThemeFonts('butterfly', loader);
    expect(loader).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([a, b]);
  });

  it('加载失败不抛出（界面继续用回落字体），下次应用主题时重试', async () => {
    const loader = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({});
    await expect(loadThemeFonts('butterfly', loader)).resolves.toBeUndefined();
    await loadThemeFonts('butterfly', loader);
    expect(loader).toHaveBeenCalledTimes(2);
    await loadThemeFonts('butterfly', loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('只有「庄周梦蝶」有字体加载器，能引入楷体样式', async () => {
    expect(Object.keys(THEME_FONT_LOADERS)).toEqual(['butterfly']);
    await expect(THEME_FONT_LOADERS.butterfly!()).resolves.toBeDefined();
  });

  it('默认使用当前主题登记的加载函数', async () => {
    await expect(loadThemeFonts('noir')).resolves.toBeUndefined();
    await expect(loadThemeFonts('butterfly')).resolves.toBeUndefined();
  });
});
