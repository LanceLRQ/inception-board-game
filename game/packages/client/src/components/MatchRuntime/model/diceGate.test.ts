import { describe, it, expect } from 'vitest';
import type { DicePurpose, LastDiceRoll, MatchView } from '@icgame/game-engine';
import {
  diceConclusions,
  diceFaceHint,
  diceGateModel,
  diceRuleHint,
  diceSecondsLeft,
} from './diceGate';

const view = (pendingDiceRoll: MatchView['pendingDiceRoll']) => ({ pendingDiceRoll }) as MatchView;

describe('diceGateModel', () => {
  it('没有闸门时为 null', () => {
    expect(diceGateModel(view(null), '1')).toBeNull();
    expect(diceGateModel(undefined, '1')).toBeNull();
  });

  const gate = {
    id: 3,
    purpose: 'tsunami' as const,
    by: null,
    target: null,
    rollers: ['1', '2', '4'],
    rolled: ['2'],
  };

  it('按名单列出每个人掷没掷，本人被点名且没掷时可以掷', () => {
    const m = diceGateModel(view(gate), '1')!;
    expect(m.rollers).toEqual([
      { id: '1', rolled: false, mine: true },
      { id: '2', rolled: true, mine: false },
      { id: '4', rolled: false, mine: false },
    ]);
    expect(m.rolledCount).toBe(1);
    expect(m.canRoll).toBe(true);
    expect(m).toMatchObject({ id: 3, purpose: 'tsunami' });
  });

  it('本人已掷或不在名单里时只能等', () => {
    expect(diceGateModel(view(gate), '2')!.canRoll).toBe(false);
    expect(diceGateModel(view(gate), '0')!.canRoll).toBe(false);
    expect(diceGateModel(view(gate), null)!.canRoll).toBe(false);
  });
});

describe('diceSecondsLeft', () => {
  it('从看到闸门起算，向上取整，到点后为 0', () => {
    expect(diceSecondsLeft(1_000, 1_000, 15_000)).toBe(15);
    expect(diceSecondsLeft(1_000, 1_001, 15_000)).toBe(15);
    expect(diceSecondsLeft(1_000, 15_000, 15_000)).toBe(1);
    expect(diceSecondsLeft(1_000, 16_000, 15_000)).toBe(0);
    expect(diceSecondsLeft(1_000, 30_000, 15_000)).toBe(0);
  });
});

const shootRule = {
  kind: 'shoot',
  deathFaces: [1],
  moveFaces: [2, 3, 4],
} as const;

const ruleKeys: Record<DicePurpose, string> = {
  shoot: 'diceGate.rule.shoot',
  sudger: 'diceGate.rule.sudger',
  imperial: 'diceGate.rule.imperial',
  venusMirror: 'diceGate.rule.venusMirror',
  pluto: 'diceGate.rule.pluto',
  joker: 'diceGate.rule.joker',
  geminiChoice: 'diceGate.rule.geminiChoice',
  geminiSync: 'diceGate.rule.geminiSync',
  martyr: 'diceGate.rule.martyr',
  spaceFall: 'diceGate.rule.spaceFall',
  tsunami: 'diceGate.rule.tsunami',
};

describe('掷骰规则提示', () => {
  it.each(Object.entries(ruleKeys) as [DicePurpose, string][])(
    '%s 使用专属规则文案',
    (purpose, key) => {
      expect(diceRuleHint(purpose)).toMatchObject({ key });
    },
  );

  it('号角需要严格大于目标修正后的骰点', () => {
    expect(diceRuleHint('shoot', { ...shootRule, hornTargetRoll: 3 })).toEqual({
      key: 'diceGate.rule.horn',
      params: { target: 3 },
    });
  });

  it('判定说明区分变体的击杀、移层和未命中骰面', () => {
    expect(diceFaceHint({ ...shootRule, deathFaces: [1, 2, 5], moveFaces: [3, 4] }, '、')).toEqual({
      key: 'diceGate.faces',
      params: { kill: '1、2、5', move: '3、4', miss: '6' },
    });
  });
});

function conclusions(purpose: DicePurpose, points: number[], extra: Partial<LastDiceRoll> = {}) {
  return diceConclusions({
    id: 7,
    purpose,
    by: '1',
    target: '2',
    rolls: [{ player: '2', dice: points }],
    ...extra,
  });
}

describe('掷骰结论', () => {
  it('SHOOT 使用引擎的修正点数和结论', () => {
    expect(
      conclusions('shoot', [5], {
        rule: { ...shootRule, deathFaces: [1, 4], moveFaces: [2, 3] },
        settlement: { kind: 'shoot', settledRoll: 4, outcome: 'kill' },
      }),
    ).toEqual([{ key: 'diceGate.result.kill', params: { n: 4 }, tone: 'hit' }]);
    expect(
      conclusions('shoot', [4], {
        rule: shootRule,
        settlement: { kind: 'shoot', settledRoll: 4, outcome: 'pending' },
      }),
    ).toEqual([{ key: 'diceGate.result.shootPending', params: { n: 4 }, tone: 'info' }]);
  });

  it('皇城改骰后按普通 SHOOT 判定', () => {
    expect(
      conclusions('imperial', [6], {
        rule: shootRule,
        settlement: { kind: 'shoot', settledRoll: 3, outcome: 'move' },
      }),
    ).toEqual([{ key: 'diceGate.result.move', params: { n: 3 }, tone: 'hit' }]);
  });

  it('号角必须严格超过目标骰，平点仍使用原判定', () => {
    const rule = { ...shootRule, hornTargetRoll: 3 };
    expect(
      conclusions('shoot', [3], {
        rule,
        settlement: { kind: 'shoot', settledRoll: 3, outcome: 'move' },
      }),
    ).toEqual([
      { key: 'diceGate.result.move', params: { n: 3 }, tone: 'hit' },
      { key: 'diceGate.result.hornBase', params: { n: 3, target: 3 }, tone: 'info' },
    ]);
    expect(
      conclusions('shoot', [4], {
        rule,
        settlement: { kind: 'shoot', settledRoll: 3, outcome: 'kill' },
      }),
    ).toEqual([{ key: 'diceGate.result.hornKill', params: { n: 4, target: 3 }, tone: 'hit' }]);
  });

  it.each([
    [1, 'kill', 'hit'],
    [4, 'move', 'hit'],
    [5, 'miss', 'miss'],
  ])('镜界用普通骰面，%i 点判定为 %s', (n, outcome, tone) => {
    expect(conclusions('venusMirror', [n], { rule: shootRule })).toEqual([
      { key: `diceGate.result.${outcome}`, params: { n }, tone },
    ]);
  });

  it('定罪逐颗显示修正后的判定，仍由射手挑一颗', () => {
    expect(
      conclusions('sudger', [2, 6], {
        rule: shootRule,
        settlement: { kind: 'sudger', effectiveA: 1, effectiveB: 5 },
      }),
    ).toEqual([
      { key: 'diceGate.result.kill', params: { n: 1 }, tone: 'hit', die: 1 },
      { key: 'diceGate.result.miss', params: { n: 5 }, tone: 'miss', die: 2 },
    ]);
  });

  it.each([
    ['pluto', [5], 6],
    ['joker', [4], 2],
    ['geminiChoice', [3, 5], 8],
  ] as const)('%s 展示骰点决定的张数及引擎实际抽牌数', (purpose, points, count) => {
    const expected = purpose === 'geminiChoice' ? 8 : points[0];
    expect(conclusions(purpose, [...points], { settlement: { kind: 'draw', count } })).toEqual([
      {
        key: purpose === 'pluto' ? 'diceGate.result.baseDraw' : 'diceGate.result.draw',
        params: { n: count, base: expected },
        tone: 'accent',
      },
    ]);
  });

  it('协同显示触发阈值两侧的实际锁值，减少时最低为零', () => {
    expect(
      conclusions('geminiSync', [4], { settlement: { kind: 'heartLock', from: 1, to: 0 } }),
    ).toEqual([{ key: 'diceGate.result.heartLock', params: { from: 1, to: 0 }, tone: 'accent' }]);
    expect(
      conclusions('geminiSync', [3], { settlement: { kind: 'heartLock', from: 1, to: 1 } }),
    ).toEqual([{ key: 'diceGate.result.heartLockSame', params: { n: 1 }, tone: 'info' }]);
  });

  it('牺牲显示心锁的实际变化以及进入迷失层', () => {
    expect(
      conclusions('martyr', [3], { settlement: { kind: 'heartLock', from: 2, to: 3 } }),
    ).toEqual([
      { key: 'diceGate.result.heartLock', params: { from: 2, to: 3 }, tone: 'accent' },
      { key: 'diceGate.result.sacrificeLimbo', tone: 'info' },
    ]);
    expect(
      conclusions('martyr', [2], { settlement: { kind: 'heartLock', from: 2, to: 2 } }),
    ).toEqual([
      { key: 'diceGate.result.heartLockSame', params: { n: 2 }, tone: 'info' },
      { key: 'diceGate.result.sacrificeLimbo', tone: 'info' },
    ]);
  });

  it('深空坠落将掷中原层或 5/6 的人送入迷失层，其余移动到点数对应层', () => {
    expect(
      conclusions('spaceFall', [], {
        rule: { kind: 'spaceFall', layer: 2 },
        rolls: [
          { player: '1', dice: [2] },
          { player: '2', dice: [5] },
          { player: '3', dice: [4] },
        ],
      }),
    ).toEqual([
      { key: 'diceGate.result.fall', player: '1', params: { n: 2 }, tone: 'miss' },
      { key: 'diceGate.result.fall', player: '2', params: { n: 5 }, tone: 'miss' },
      { key: 'diceGate.result.moveLayer', player: '3', params: { n: 4 }, tone: 'info' },
    ]);
  });

  it('海啸 5 点仍受灾，6 点安全', () => {
    expect(
      conclusions('tsunami', [], {
        rolls: [
          { player: '1', dice: [5] },
          { player: '2', dice: [6] },
        ],
      }),
    ).toEqual([
      { key: 'diceGate.result.sweptAway', player: '1', params: { n: 5 }, tone: 'miss' },
      { key: 'diceGate.result.safe', player: '2', params: { n: 6 }, tone: 'accent' },
    ]);
  });

  it('旧版射击记录只有原始点数时不会猜测命中，空记录显示已取消', () => {
    expect(conclusions('shoot', [1])).toEqual([{ key: 'diceGate.result.revealed', tone: 'info' }]);
    expect(conclusions('shoot', [], { rolls: [] })).toEqual([
      { key: 'diceGate.result.cancelled', tone: 'info' },
    ]);
  });
});
