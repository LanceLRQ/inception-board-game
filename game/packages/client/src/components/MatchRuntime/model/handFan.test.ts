import { describe, expect, it } from 'vitest';
import { computeCardTilt, computeHandFan, isDragPlayCommit } from './handFan';

describe('手牌扇形', () => {
  it('空手无布局，单牌居中', () => {
    expect(computeHandFan(0, null)).toEqual([]);
    expect(computeHandFan(1, null)).toEqual([{ angleDeg: 0, arcY: 0, spreadX: 0, zIndex: 1 }]);
  });

  it('奇偶张数都左右对称，牌再多也不超过九度', () => {
    for (const count of [5, 6, 30]) {
      const fan = computeHandFan(count, null);
      expect(fan).toHaveLength(count);
      expect(fan[0]!.arcY).toBeGreaterThan(fan[Math.floor(count / 2)]!.arcY);
      fan.forEach((card, i) => {
        expect(card.angleDeg).toBeCloseTo(-fan[count - i - 1]!.angleDeg);
        expect(Math.abs(card.angleDeg)).toBeLessThanOrEqual(9);
        expect(card.spreadX).toBe(0);
      });
    }
  });

  it('活动牌回正置顶，相邻牌向外让位且距离越远移动越小', () => {
    const fan = computeHandFan(6, 2);
    expect(fan[2]).toMatchObject({ angleDeg: 0, arcY: 0, spreadX: 0 });
    expect(fan.every((card, i) => i === 2 || card.zIndex < fan[2]!.zIndex)).toBe(true);
    expect(fan[1]!.spreadX).toBeLessThan(fan[0]!.spreadX);
    expect(fan[1]!.spreadX).toBe(-fan[3]!.spreadX);
    expect(fan[3]!.spreadX).toBeGreaterThan(fan[4]!.spreadX);
  });
});

describe('指针倾斜与拖拽', () => {
  it('中央无倾角，反光跟随指针', () => {
    expect(computeCardTilt(0, 0)).toEqual({ rotateX: 0, rotateY: 0, glareX: 50, glareY: 50 });
    expect(computeCardTilt(0.5, -0.5, 6)).toEqual({
      rotateX: 3,
      rotateY: 3,
      glareX: 75,
      glareY: 25,
    });
  });

  it('越界坐标限制在牌角', () => {
    expect(computeCardTilt(-2, 2)).toEqual({ rotateX: -8, rotateY: -8, glareX: 0, glareY: 100 });
    expect(computeCardTilt(2, -2)).toEqual({ rotateX: 8, rotateY: 8, glareX: 100, glareY: 0 });
  });

  it('只有向上达到阈值才打出', () => {
    expect(isDragPlayCommit(-80)).toBe(true);
    expect(isDragPlayCommit(-79)).toBe(false);
    expect(isDragPlayCommit(100)).toBe(false);
    expect(isDragPlayCommit(-60, 60)).toBe(true);
  });
});
