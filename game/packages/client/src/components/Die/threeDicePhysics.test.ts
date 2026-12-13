import { Euler, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { describe, expect, it } from 'vitest';
import {
  computeDiceSlots,
  DICE_FACE_ORDER,
  localFaceNormal,
  sampleDicePreview,
  sampleDiceThrow,
  targetEulerForFace,
} from './threeDicePhysics';

const up = new Vector3(0, 1, 0);
const single = { value: 3, slotIndex: 0, total: 1, seed: 17 };

describe('骰面与朝向', () => {
  it('逐组与实际圆角盒中央三角形的法向量对账，相对两面之和为七', () => {
    const box = new RoundedBoxGeometry(1, 1, 1, 4, 0.14);
    expect(DICE_FACE_ORDER).toEqual([3, 4, 1, 6, 2, 5]);
    expect(box.groups).toHaveLength(6);
    for (const { start, count, materialIndex } of box.groups) {
      const value = DICE_FACE_ORDER[materialIndex!]!;
      const normal = new Vector3().fromBufferAttribute(
        box.getAttribute('normal'),
        start + count / 2,
      );
      expect(normal.distanceTo(new Vector3(...localFaceNormal(value)))).toBeLessThan(1e-6);
      expect(value + DICE_FACE_ORDER[materialIndex! ^ 1]!).toBe(7);
    }
    box.dispose();
  });

  it.each(DICE_FACE_ORDER)('点数 %i 在标准姿态和各个偏航角均朝上', (value) => {
    const { x, y, z } = targetEulerForFace(value);
    const normal = new Vector3(...localFaceNormal(value));
    expect(
      normal
        .clone()
        .applyEuler(new Euler(x, y, z, 'XYZ'))
        .distanceTo(up),
    ).toBeLessThan(1e-6);
    for (const seed of [0, 1, 2, 37, 42]) {
      const { rotation } = sampleDiceThrow(1, { ...single, value, seed });
      expect(
        normal
          .clone()
          .applyEuler(new Euler(...rotation, 'XYZ'))
          .distanceTo(up),
      ).toBeLessThan(1e-6);
    }
  });

  it('非法点数按一点处理', () => {
    for (const value of [0, 7, -1, 2.5, NaN]) {
      expect(targetEulerForFace(value)).toEqual(targetEulerForFace(1));
      expect(localFaceNormal(value)).toEqual([0, 1, 0]);
    }
  });
});

describe('抛掷轨迹', () => {
  it.each([1, 2, 3, 4, 5, 6])('%i 颗骰子对称落位且偏航后仍有间隙', (total) => {
    const slots = computeDiceSlots(total);
    expect(slots).toHaveLength(total);
    expect(slots.reduce((sum, s) => sum + s.x, 0)).toBeCloseTo(0);
    expect(slots.reduce((sum, s) => sum + s.z, 0)).toBeCloseTo(0);
    slots.forEach(({ x, z }, slotIndex) => {
      const pose = sampleDiceThrow(1, { ...single, total, slotIndex });
      expect(pose.position).toEqual([x, 0.5, z]);
      expect(pose.bounceImpact).toBe(0);
      for (const other of slots.slice(slotIndex + 1)) {
        expect(Math.hypot(x - other.x, z - other.z)).toBeGreaterThan(Math.SQRT2);
      }
    });
  });

  it('自定义中心间距，超过六颗时仍保留所有骰子', () => {
    expect(computeDiceSlots(2, 2)).toEqual([
      { x: -1, z: 0 },
      { x: 1, z: 0 },
    ]);
    expect(computeDiceSlots(10)).toHaveLength(10);
  });

  it('从空中起手，腾空后两次反弹逐渐变低，冲击衰减并微滑至终点', () => {
    const at = (t: number) => sampleDiceThrow(t, single);
    const height = (t: number) => at(t).position[1];
    expect(height(0)).toBeGreaterThan(0.5);
    expect(height(0.22)).toBeGreaterThan(height(0));
    expect(height(0.22)).toBeGreaterThan(height(0.64));
    expect(height(0.64)).toBeGreaterThan(height(0.86));
    for (const t of [0.5, 0.78, 0.94]) {
      expect(height(t)).toBeLessThan(height(t - 0.04));
      expect(at(t).bounceImpact).toBeGreaterThan(0);
    }
    expect(at(0.5).bounceImpact).toBeGreaterThan(at(0.78).bounceImpact);
    expect(at(0.78).bounceImpact).toBeGreaterThan(at(0.94).bounceImpact);
    expect(at(0.96).position[0]).toBeLessThan(0);
    expect(at(-1)).toEqual(at(0));
    expect(at(2)).toEqual(at(1));
  });

  it('同一掷骰可复现，不同种子改变偏航', () => {
    expect(sampleDiceThrow(0.4, single)).toEqual(sampleDiceThrow(0.4, single));
    expect(sampleDiceThrow(1, single).rotation).not.toEqual(
      sampleDiceThrow(1, { ...single, seed: 9 }).rotation,
    );
  });

  it('预览持续悬空、呼吸与自旋', () => {
    const a = sampleDicePreview(0);
    const b = sampleDicePreview(1);
    expect(a.position[1]).toBeGreaterThan(0.8);
    expect(b.position[1]).toBeGreaterThan(a.position[1]);
    expect(b.rotation[1]).toBeGreaterThan(a.rotation[1]);
    expect(b.bounceImpact).toBe(0);
  });
});
