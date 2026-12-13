import { describe, it, expect } from 'vitest';
import { deckStackLayers, playedCardTilt, PLAYED_VISIBLE, playedStrip } from './PileRow';

describe('playedStrip', () => {
  it('不超过上限时全部摆出，不折叠', () => {
    expect(playedStrip([])).toEqual({ shown: [], folded: 0 });
    expect(playedStrip(['a', 'b'])).toEqual({ shown: ['a', 'b'], folded: 0 });
  });

  it('超过上限时只摆最近的几张，更早的计入折叠数', () => {
    const played = Array.from({ length: PLAYED_VISIBLE + 2 }, (_, i) => `c${i}`);
    const { shown, folded } = playedStrip(played);
    expect(shown).toEqual(played.slice(2));
    expect(folded).toBe(2);
  });
});

describe('实体牌堆', () => {
  it('空堆没有厚度，超量最多五层', () => {
    expect(deckStackLayers(0, 0)).toBe(0);
    expect(deckStackLayers(0, 80)).toBe(0);
    expect(deckStackLayers(90, 80)).toBe(5);
  });

  it('剩余量每五分之一增加一层', () => {
    expect([1, 16, 17, 40, 64, 80].map((n) => deckStackLayers(n, 80))).toEqual([1, 1, 2, 3, 4, 5]);
  });

  it('同张牌在同一位置保持倾角，同名牌错开', () => {
    const tilt = playedCardTilt('action_kick', 1);
    expect(playedCardTilt('action_kick', 1)).toBe(tilt);
    expect(playedCardTilt('action_kick', 2)).not.toBe(tilt);
    expect(playedCardTilt('action_shoot', 1)).not.toBe(tilt);
    for (let i = 0; i < 150; i++)
      expect(Math.abs(playedCardTilt('action_kick', i))).toBeLessThanOrEqual(5);
  });
});
