// 快照恢复时的形状校验

import { describe, it, expect } from 'vitest';
import { checkStateInvariants } from '../engine/stateInvariants.js';
import { InceptionCityGame } from '../game.js';
import type { SetupState } from '../setup.js';
import { CURRENT_SCHEMA_VERSION } from '../migrations.js';
import { createMatch, matchFromSnapshot, type GameDef, type MatchState } from './matchRunner.js';

const game: GameDef<SetupState> = InceptionCityGame;

function valid(): MatchState<SetupState> {
  return createMatch(game, { numPlayers: 4, setupData: { rngSeed: 'snap' }, seed: 'snap' });
}

function broken(patch: (s: Record<string, unknown>) => void): unknown {
  const raw = JSON.parse(JSON.stringify(valid())) as Record<string, unknown>;
  patch(raw);
  return raw;
}

function gOf(s: Record<string, unknown>): Record<string, unknown> {
  return s.G as Record<string, unknown>;
}

function ctxOf(s: Record<string, unknown>): Record<string, unknown> {
  return s.ctx as Record<string, unknown>;
}

describe('对局运行器 · 快照校验', () => {
  it('合法快照经 JSON 往返后原样返回', () => {
    const s = valid();
    expect(matchFromSnapshot<SetupState>(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it.each([
    ['不是对象', 'oops', '不是对象'],
    ['null', null, '不是对象'],
    ['缺少 G', broken((s) => delete s.G), 'G'],
    ['缺少 ctx', broken((s) => delete s.ctx), 'ctx'],
    ['人数不是正整数', broken((s) => (ctxOf(s).numPlayers = 0)), 'ctx.numPlayers'],
    ['出牌顺序不是字符串数组', broken((s) => (ctxOf(s).playOrder = [1, 2])), 'ctx.playOrder'],
    ['出牌位置越界', broken((s) => (ctxOf(s).playOrderPos = 99)), 'ctx.playOrderPos'],
    [
      '当前玩家不在出牌顺序里',
      broken((s) => (ctxOf(s).currentPlayer = 'ghost')),
      'ctx.currentPlayer',
    ],
    ['阶段类型不对', broken((s) => (ctxOf(s).phase = 3)), 'ctx.phase'],
    ['回合数为负', broken((s) => (ctxOf(s).turn = -1)), 'ctx.turn'],
    ['随机数状态是小数', broken((s) => (s.rngState = 1.5)), 'rngState'],
    ['随机数状态是随意字符串', broken((s) => (s.rngState = 'abc')), 'rngState'],
    [
      '随机数状态的密钥不是 64 位小写十六进制',
      broken((s) => (s.rngState = `${'G'.repeat(64)}:0`)),
      'rngState',
    ],
    [
      '随机数状态的计数器不是非负整数',
      broken((s) => (s.rngState = `${'a'.repeat(64)}:-1`)),
      'rngState',
    ],
    ['随机数状态缺失', broken((s) => delete s.rngState), 'rngState'],
    ['随机数状态是对象', broken((s) => (s.rngState = { a: 1 })), 'rngState'],
    ['版本号为负', broken((s) => (s.stateID = -1)), 'stateID'],
  ])('%s：抛错并指出字段', (_label, raw, field) => {
    expect(() => matchFromSnapshot(raw)).toThrow(field);
  });

  describe('对局状态形状校验', () => {
    const cases: [string, unknown, string][] = [
      ['G 缺 playerOrder', broken((s) => delete gOf(s).playerOrder), 'playerOrder'],
      ['G.players 是数组', broken((s) => (gOf(s).players = [])), 'players'],
      [
        'playerOrder 里有不在 players 里的 ID',
        broken((s) => (gOf(s).playerOrder = ['0', '1', '2', '3', 'ghost'])),
        'ghost',
      ],
      ['G 缺 dreamMasterID', broken((s) => delete gOf(s).dreamMasterID), 'dreamMasterID'],
      ['G 缺 layers', broken((s) => delete gOf(s).layers), 'layers'],
    ];

    it.each(cases)('带 Game 定义：%s 时抛错并指出问题', (_label, raw, what) => {
      expect(() => matchFromSnapshot<SetupState>(raw, game)).toThrow(
        new RegExp(`对局快照无效：.*${what}`),
      );
    });

    it.each(cases)('不带 Game 定义：%s 时不校验', (_label, raw) => {
      expect(() => matchFromSnapshot<SetupState>(raw)).not.toThrow();
    });

    it.each([
      undefined,
      [],
      { ghost: {} },
      { '0': [] },
      { '0': { 0: 'empty' } },
      { '0': { 5: 'coin' } },
      { '0': { '01': 'coin' } },
      { '0': { 2: 'invalid' } },
    ])('拒绝损坏的窥视快照 %j', (value) => {
      const raw = broken((s) => {
        gOf(s).peekedVaultsByPlayer = value;
      });
      expect(checkStateInvariants((raw as { G: unknown }).G).join(' ')).toContain(
        'peekedVaultsByPlayer',
      );
      expect(() => matchFromSnapshot(raw, game)).toThrow('peekedVaultsByPlayer');
    });

    it('合法快照带 Game 定义通过校验', () => {
      const s = valid();
      expect(() =>
        matchFromSnapshot<SetupState>(JSON.parse(JSON.stringify(s)), game),
      ).not.toThrow();
    });

    it('钩子返回描述时抛错，描述原样带出', () => {
      const custom: GameDef<SetupState> = { ...game, validate: () => '某某不对' };
      expect(() =>
        matchFromSnapshot<SetupState>(JSON.parse(JSON.stringify(valid())), custom),
      ).toThrow('对局快照无效：某某不对');
    });
  });

  describe('迁移旧版本状态', () => {
    const later = [
      'pendingUnlock',
      'pendingGraft',
      'pendingResonance',
      'pendingGravity',
      'shiftSnapshot',
      'pendingResponseWindow',
      'pendingSudgerRolls',
      'playedCardsThisTurn',
      'lastPlayedCardThisTurn',
      'lastShootRoll',
      'removedFromGame',
    ];
    function oldSnapshot(version: number): unknown {
      return broken((s) => {
        const g = s.G as Record<string, unknown>;
        for (const key of later) delete g[key];
        g.schemaVersion = version;
      });
    }

    it('传入 Game 定义后旧版本状态被迁移到当前版本并补齐字段', () => {
      const m = matchFromSnapshot<SetupState>(oldSnapshot(7), game);
      expect(m.G.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(m.G.playedCardsThisTurn).toEqual([]);
      expect(m.G.removedFromGame).toEqual([]);
      expect(m.G.lastShootRoll).toBeNull();
      expect(m.G.pendingUnlock).toBeNull();
    });

    it('第 9 版快照里的旧牌 id 与旧技能标识恢复时被改成统一后的标识（服务端快照恢复走这条路）', () => {
      const raw = broken((s) => {
        const g = s.G as Record<string, unknown>;
        g.schemaVersion = 9;
        const players = g.players as Record<string, { hand: string[]; skillUsedThisTurn: object }>;
        players['0']!.hand = ['action_shoot_king', 'action_shoot_armor'];
        players['0']!.skillUsedThisTurn = { 'dm_saturn_territory.world.skill': 1 };
      });
      const m = matchFromSnapshot<SetupState>(raw, game);
      expect(m.G.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
      expect(m.G.players['0']!.hand).toEqual(['action_shoot_assassin', 'action_shoot_drill']);
      expect(m.G.players['0']!.skillUsedThisTurn).toEqual({ 'dm_saturn_territory.worldview': 1 });
    });

    it('当前版本的快照迁移后原样返回', () => {
      const s = valid();
      expect(matchFromSnapshot<SetupState>(JSON.parse(JSON.stringify(s)), game)).toEqual(s);
    });

    it('状态版本高于当前版本时抛错', () => {
      const raw = broken((s) => {
        (s.G as Record<string, unknown>).schemaVersion = CURRENT_SCHEMA_VERSION + 1;
      });
      expect(() => matchFromSnapshot<SetupState>(raw, game)).toThrow('快照版本');
    });

    it('不传 Game 定义时不迁移', () => {
      const m = matchFromSnapshot<SetupState>(oldSnapshot(7));
      expect(m.G.schemaVersion).toBe(7);
      expect(m.G.playedCardsThisTurn).toBeUndefined();
    });

    it('Game 定义没有迁移钩子时不迁移', () => {
      const withoutMigrate: GameDef<SetupState> = { ...game, migrate: undefined };
      const m = matchFromSnapshot<SetupState>(oldSnapshot(7), withoutMigrate);
      expect(m.G.schemaVersion).toBe(7);
    });
  });
});
