import { expect, it, vi } from 'vitest';
import { Filter, defaultFilterVert } from 'pixi.js';
import {
  CARD_FOIL_FRAGMENT,
  DREAM_AMBIENT_FRAGMENT,
  SHOCKWAVE_FRAGMENT,
  createCardFoilFilter,
  createDreamAmbientFilter,
  createShockwaveFilter,
} from './pixiShaders';

vi.mock('pixi.js', () => ({ defaultFilterVert: 'vertex', Filter: { from: vi.fn(() => ({})) } }));

for (const [name, source, create] of [
  ['冲击波', SHOCKWAVE_FRAGMENT, createShockwaveFilter],
  ['卡面', CARD_FOIL_FRAGMENT, createCardFoilFilter],
  ['氛围', DREAM_AMBIENT_FRAGMENT, createDreamAmbientFilter],
] as const) {
  it(name + ' 使用高精度且所有平滑区间正序', () => {
    expect(source.startsWith('precision highp float;')).toBe(true);
    expect(source).not.toMatch(/\buniform\b[^;]*=/);
    expect(source).toContain('out vec4 finalColor;');
    const calls = [...source.matchAll(/smoothstep\s*\(([^,]+),([^,]+),/g)];
    expect(calls.length).toBeGreaterThan(0);
    for (const [, lo, hi] of calls) expect(Number(lo)).toBeLessThan(Number(hi));
  });
  it(name + ' 工厂传入配套顶点程序和逐项匹配的资源', () => {
    create();
    const options = vi.mocked(Filter.from).mock.lastCall![0];
    expect(options.gl).toEqual({
      vertex: defaultFilterVert,
      fragment: '#version 300 es\n' + source,
    });
    const fx = options.resources!.fx;
    const declared = [...source.matchAll(/uniform (\w+) (\w+);/g)].filter(
      ([, , key]) => !['uTexture', 'uInputSize', 'uInputClamp', 'uOutputFrame'].includes(key!),
    );
    expect(Object.keys(fx).sort()).toEqual(declared.map(([, , key]) => key).sort());
    for (const [, type, key] of declared) {
      const field = fx[key!];
      expect(field.type).toBe(type === 'float' ? 'f32' : type + '<f32>');
      if (type === 'float') expect(field.value).toBe(0);
      else {
        expect(field.value).toBeInstanceOf(Float32Array);
        expect(field.value).toHaveLength(Number(type!.at(-1)));
        expect(field.value.every(Number.isFinite)).toBe(true);
      }
    }
  });
}
it('冲击波两端直出原图，卡面零消融跳过噪声', () => {
  expect(SHOCKWAVE_FRAGMENT).toMatch(
    /uProgress <= 0\.0 \|\| uProgress >= 1\.0\) \{\s*finalColor = src;\s*return;/,
  );
  expect(CARD_FOIL_FRAGMENT).toMatch(/if \(uDissolve > 0\.0\) \{\s*float field = noise/);
});
