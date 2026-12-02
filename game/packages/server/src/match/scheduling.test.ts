import { describe, it, expect } from 'vitest';
import { InceptionCityGame } from '@icgame/game-engine';
import type { SetupState } from '@icgame/game-engine/setup';
import { applyMove, createMatch, type GameDef, type MatchState } from '@icgame/game-engine/runner';
import {
  limboThiefTurn,
  masterMoveTurn,
  thiefActionTurn,
  unlockWindowForMaster,
} from '../testing/botTurnState.js';
import { DEFAULT_TIMING, planNext, timeoutAction, type TimingConfig } from './scheduling.js';

const game: GameDef<SetupState> = InceptionCityGame;
const timing: TimingConfig = { botStepDelayMs: 111, pendingTimeoutMs: 2222, turnTimeoutMs: 33_333 };

function newMatch(n = 5): MatchState<SetupState> {
  return createMatch(game, { numPlayers: n, setupData: { rngSeed: 'sched' }, seed: 'sched' });
}

/** 走完布置阶段，进入回合主人正常行动 */
function afterSetup(n = 5): MatchState<SetupState> {
  const s = newMatch(n);
  const out = applyMove(game, s, {
    playerID: s.ctx.currentPlayer,
    move: 'completeSetup',
    args: [],
  });
  if (!out.ok) throw new Error('setup failed');
  return out.state;
}

const allSeats = (n: number): string[] => Array.from({ length: n }, (_, i) => String(i));

describe('planNext', () => {
  it('布置阶段直接给出自动动作与短延迟', () => {
    const plan = planNext(newMatch(), allSeats(5), timing);
    expect(plan.kind).toBe('auto');
    if (plan.kind === 'auto') {
      expect(plan.delayMs).toBe(111);
      expect(plan.action.move).toBe('completeSetup');
    }
  });

  it('全部座位自动时，回合内也给出自动动作', () => {
    const plan = planNext(afterSetup(), [], timing);
    expect(plan.kind).toBe('auto');
  });

  it('普通真人抽牌等待 5 秒，超时正常抽牌', () => {
    const plan = planNext(afterSetup(), allSeats(5), timing);
    expect(plan).toEqual({ kind: 'deadline', delayMs: 5000 });
    expect(timeoutAction(afterSetup())?.move).toBe('doDraw');
  });

  it('真人小丑延长抽牌时限，超时代发正常抽牌', () => {
    const s = afterSetup();
    s.G.players[s.G.currentPlayerID]!.characterId = 'thief_joker';
    expect(planNext(s, allSeats(5), timing)).toEqual({ kind: 'deadline', delayMs: 30_000 });
    expect(timeoutAction(s)?.move).toBe('doDraw');
  });

  it('响应窗口用窗口自己的时长', () => {
    const s = afterSetup();
    const withWindow = {
      ...s,
      G: {
        ...s.G,
        pendingResponseWindow: { responders: ['1'], responded: [], timeoutMs: 7777 },
      },
    } as unknown as MatchState<SetupState>;
    expect(planNext(withWindow, allSeats(5), timing)).toEqual({ kind: 'deadline', delayMs: 7777 });
  });

  it('响应窗口从开启时刻计算已用时间，截止后不再排 Bot 短延迟', () => {
    const { state, master } = unlockWindowForMaster();
    expect(planNext(state, [master], timing, [], 0, 5_000)).toEqual({
      kind: 'deadline',
      delayMs: 25_000,
    });
    expect(planNext(state, [], timing, [master], 0, 30_100)).toEqual({
      kind: 'deadline',
      delayMs: 0,
    });
    expect(
      planNext(state, [master], { ...timing, responseTimeoutCapMs: 6_000 }, [], 0, 5_000),
    ).toEqual({ kind: 'deadline', delayMs: 1_000 });
    const ordinary = afterSetup();
    expect(planNext(ordinary, allSeats(5), timing, [], 0, 30_100)).toEqual(
      planNext(ordinary, allSeats(5), timing),
    );
  });

  it('日冕律令有独立时限，原解封的时限归零时也先等律令', () => {
    const { state, actor, master } = unlockWindowForMaster();
    const pending = {
      ...state,
      G: {
        ...state.G,
        pendingSaturnDecree: {
          masterID: actor,
          userID: master,
          cardId: 'action_unlock' as const,
          move: 'respondCancelUnlock',
          args: [],
        },
      },
    };
    expect(planNext(pending, allSeats(5), timing, [], 0, 30_100)).toEqual({
      kind: 'deadline',
      delayMs: 30_000,
    });
    expect(timeoutAction(pending)).toMatchObject({
      playerID: actor,
      move: 'respondSaturnDecree',
      args: [null],
    });
  });

  it('响应窗口的时长受上限约束，上限更大时仍用窗口自己的', () => {
    const s = afterSetup();
    const withWindow = {
      ...s,
      G: {
        ...s.G,
        pendingResponseWindow: { responders: ['1'], responded: [], timeoutMs: 7777 },
      },
    } as unknown as MatchState<SetupState>;
    expect(planNext(withWindow, allSeats(5), { ...timing, responseTimeoutCapMs: 50 })).toEqual({
      kind: 'deadline',
      delayMs: 50,
    });
    expect(planNext(withWindow, allSeats(5), { ...timing, responseTimeoutCapMs: 99_999 })).toEqual({
      kind: 'deadline',
      delayMs: 7777,
    });
  });

  it('其他待结算事项用待结算时长', () => {
    const s = afterSetup();
    const pending = {
      ...s,
      G: { ...s.G, pendingGraft: { playerID: '1' } },
    } as unknown as MatchState<SetupState>;
    const plan = planNext(pending, allSeats(5), timing);
    expect(plan).toEqual({ kind: 'deadline', delayMs: 2222 });
  });

  it('不挡住其他行动的待选择不缩短回合主人的时限', () => {
    const s = afterSetup();
    const owner = s.ctx.currentPlayer;
    const other = s.ctx.playOrder.find((id) => id !== owner)!;
    const pending = {
      ...s,
      G: {
        ...s.G,
        turnPhase: 'action',
        pendingAriesChoice: { ariesID: other, victimLayer: 1, victimID: owner },
      },
    } as unknown as MatchState<SetupState>;
    const plan = planNext(pending, allSeats(5), timing);
    expect(plan).toEqual({ kind: 'deadline', delayMs: 33_333 });
  });

  it('轮到真人应答（被 SHOOT、天秤分牌、处女）时不立刻代答：挂待结算时限，到时限才由系统代答', () => {
    const s = afterSetup();
    const owner = s.ctx.currentPlayer;
    const human = s.ctx.playOrder.find((id) => id !== owner)!;
    const pendings: Array<[string, Record<string, unknown>, string]> = [
      [
        '被 SHOOT 的双鱼',
        {
          pendingShootResponse: {
            shooterID: owner,
            targetPlayerID: human,
            cardId: 'action_shoot',
            sameLayerRequired: false,
            deathFaces: [1],
            moveFaces: [2],
            extraOnMove: null,
            responseType: 'pisces',
          },
        },
        'respondShootPass',
      ],
      [
        '天秤分牌',
        { pendingLibra: { bonderPlayerID: owner, targetPlayerID: human, split: null } },
        'resolveLibraSplit',
      ],
      [
        '处女',
        { pendingVirgoChoice: { virgoID: human, triggerRoll: 6, shooterID: owner } },
        'respondVirgoPerfect',
      ],
      [
        '黑洞·吞噬的交牌',
        { turnPhase: 'draw', pendingBlackHoleLevy: { blackHoleID: owner, waiting: [human] } },
        'respondBlackHoleLevy',
      ],
      ['达尔文·淘汰的选牌', { pendingDarwinReturn: { playerID: human } }, 'respondDarwinReturn'],
      [
        '雅典娜·急智的应答',
        {
          pendingAthenaWit: {
            athenaID: human,
            userID: owner,
            cardId: 'action_kick',
            move: 'playKick',
            args: ['action_kick', human],
          },
        },
        'respondAthenaWit',
      ],
    ];
    for (const [label, patch, timeoutMove] of pendings) {
      const state = {
        ...s,
        G: { ...s.G, turnPhase: 'action', ...patch },
      } as unknown as MatchState<SetupState>;
      // 该座位是真人：不返回自动动作，而是挂待结算的时限
      expect(planNext(state, [human], timing), label).toEqual({ kind: 'deadline', delayMs: 2222 });
      // 座位是 Bot（或到时限以全部自动代答）：由系统以本人名义代答
      expect(planNext(state, [], timing).kind, label).toBe('auto');
      expect(timeoutAction(state), label).toMatchObject({
        playerID: expect.any(String),
        move: timeoutMove,
      });
    }
  });

  it('土星·律令的应答窗口：真人梦主用与解封响应窗口同一档的时限（30 秒），不用 45 秒的待结算时限；受响应上限约束', () => {
    const s = afterSetup();
    const master = s.G.dreamMasterID;
    const owner = s.G.playerOrder.find((id) => id !== master)!;
    const pending = {
      ...s,
      G: {
        ...s.G,
        turnPhase: 'action',
        pendingSaturnDecree: {
          masterID: master,
          userID: owner,
          cardId: 'action_kick',
          move: 'playKick',
          args: ['action_kick', master],
        },
      },
    } as unknown as MatchState<SetupState>;
    expect(planNext(pending, [master], { ...timing, pendingTimeoutMs: 45_000 })).toEqual({
      kind: 'deadline',
      delayMs: 30_000,
    });
    expect(planNext(pending, [master], { ...timing, responseTimeoutCapMs: 40 })).toEqual({
      kind: 'deadline',
      delayMs: 40,
    });
    // 梦主是 Bot：短延迟内以梦主本人的名义放过；到时限同样放过
    expect(planNext(pending, [owner], timing).kind).toBe('auto');
    expect(timeoutAction(pending)).toMatchObject({
      playerID: master,
      move: 'respondSaturnDecree',
      args: [null],
    });
  });

  it('掷骰闸门：真人掷骰用单独一档的 15 秒，从闸门打开起算、名单里的人共用；受响应上限约束；Bot 座位短延迟内自己掷', () => {
    const s = afterSetup();
    const thieves = s.G.playerOrder.filter((id) => id !== s.G.dreamMasterID);
    const [a, b] = thieves as [string, string];
    const gate = {
      ...s,
      G: {
        ...s.G,
        pendingDiceRoll: {
          id: 1,
          purpose: 'spaceFall',
          by: null,
          target: null,
          rollers: [a, b],
          rolled: [],
          resume: { purpose: 'spaceFall', layer: 1 },
        },
      },
    } as unknown as MatchState<SetupState>;
    expect(planNext(gate, [a, b], { ...timing, pendingTimeoutMs: 45_000 })).toEqual({
      kind: 'deadline',
      delayMs: 15_000,
    });
    // 闸门已经开了 9 秒：剩下的 6 秒；开过头不会是负数
    expect(planNext(gate, [a, b], timing, [], 9_000)).toEqual({ kind: 'deadline', delayMs: 6_000 });
    expect(planNext(gate, [a, b], timing, [], 20_000)).toEqual({ kind: 'deadline', delayMs: 0 });
    expect(planNext(gate, [a, b], { ...timing, responseTimeoutCapMs: 40 })).toEqual({
      kind: 'deadline',
      delayMs: 40,
    });
    // b 是 Bot：短延迟内以 b 本人的名义掷；到时限连真人也代掷
    const plan = planNext(gate, [a], timing);
    expect(plan).toMatchObject({ kind: 'auto', action: { playerID: b, move: 'rollDice' } });
    expect(timeoutAction(gate)).toMatchObject({ playerID: a, move: 'rollDice' });
  });

  it('对局已结束返回 none', () => {
    const s = afterSetup();
    const over = {
      ...s,
      ctx: { ...s.ctx, gameover: { winner: 'thief' } },
    } as MatchState<SetupState>;
    expect(planNext(over, [], timing)).toEqual({ kind: 'none' });
  });

  it('默认时长符合约定', () => {
    expect(DEFAULT_TIMING).toEqual({
      botStepDelayMs: 800,
      pendingTimeoutMs: 45_000,
      turnTimeoutMs: 120_000,
    });
  });
});

describe('timeoutAction', () => {
  it('轮到真人时仍能代发一步', () => {
    const s = afterSetup();
    expect(planNext(s, allSeats(5), timing).kind).toBe('deadline');
    const action = timeoutAction(s);
    expect(action).not.toBeNull();
    expect(action?.playerID).toBeDefined();
  });

  it('对局已结束时取不到动作', () => {
    const s = afterSetup();
    const over = {
      ...s,
      ctx: { ...s.ctx, gameover: { winner: 'thief' } },
    } as MatchState<SetupState>;
    expect(timeoutAction(over)).toBeNull();
  });
});

describe('Bot 出牌策略的座位范围', () => {
  it('Bot 座位（列入出牌座位）在出牌阶段出牌；没列入的座位只结束出牌阶段', () => {
    const { state, actor } = thiefActionTurn();
    const plan = planNext(state, [], timing, [actor]);
    expect(plan.kind).toBe('auto');
    if (plan.kind === 'auto') expect(plan.action.move).toBe('playUnlock');

    const unlisted = planNext(state, [], timing);
    expect(unlisted.kind === 'auto' && unlisted.action.move).toBe('endActionPhase');
    const other = planNext(state, [], timing, ['999']);
    expect(other.kind === 'auto' && other.action.move).toBe('endActionPhase');
  });

  it('真人座位轮到出牌时仍然等真人，即使列入了出牌座位', () => {
    const { state, actor } = thiefActionTurn();
    expect(planNext(state, [actor], timing, [actor]).kind).toBe('deadline');
  });

  it('超时代发永远不替座位出牌', () => {
    const { state } = thiefActionTurn();
    expect(timeoutAction(state)?.move).toBe('endActionPhase');
  });
});

describe('Bot 应答策略的座位范围', () => {
  it('列入的 Bot 梦主抵消盗梦者的解封；没列入的座位与超时代发一律放弃', () => {
    const { state, master } = unlockWindowForMaster();
    const on = planNext(state, [], timing, [master]);
    expect(on.kind === 'auto' && on.action.move).toBe('respondCancelUnlock');
    const off = planNext(state, [], timing);
    expect(off.kind === 'auto' && off.action.move).toBe('passResponse');
    expect(timeoutAction(state)?.move).toBe('passResponse');
  });

  it('真人梦主仍然等真人', () => {
    const { state, master } = unlockWindowForMaster();
    expect(planNext(state, [master], timing, [master]).kind).toBe('deadline');
  });
});

describe('Bot 复活与梦主移动的座位范围', () => {
  it('列入的 Bot 座位复活 / 移动；没列入的座位与超时代发只结束出牌阶段', () => {
    const limbo = limboThiefTurn();
    const revive = planNext(limbo.state, [], timing, [limbo.actor]);
    expect(revive.kind === 'auto' && revive.action.move).toBe('playRevive');
    const quiet = planNext(limbo.state, [], timing);
    expect(quiet.kind === 'auto' && quiet.action.move).toBe('endActionPhase');
    expect(timeoutAction(limbo.state)?.move).toBe('endActionPhase');

    const mm = masterMoveTurn();
    const move = planNext(mm.state, [], timing, [mm.actor]);
    expect(move.kind === 'auto' && move.action.move).toBe('dreamMasterMove');
    const still = planNext(mm.state, [], timing);
    expect(still.kind === 'auto' && still.action.move).toBe('endActionPhase');
    expect(timeoutAction(mm.state)?.move).toBe('endActionPhase');
  });
});

it('轮选跨过末座时，联机时限交给正在挑牌的人，超时代答也只代表该座位', () => {
  const s = afterSetup();
  const [first, second] = s.G.playerOrder;
  const bonder = s.G.playerOrder.at(-1)!;
  const pending = {
    ...s,
    G: {
      ...s.G,
      currentPlayerID: bonder,
      pendingGravity: {
        bonderPlayerID: bonder,
        targetIds: [first!, second!],
        pool: ['action_unlock'],
        pickOrder: [bonder, first!, second!],
        pickCursor: 1,
      },
    },
  };
  expect(planNext(pending, [first!, bonder], timing)).toEqual({
    kind: 'deadline',
    delayMs: timing.pendingTimeoutMs,
  });
  const action = timeoutAction(pending)!;
  expect(action).toMatchObject({
    playerID: first,
    move: 'resolveGravityPick',
    args: ['action_unlock'],
  });
  expect(applyMove(game, pending, action).ok).toBe(true);
});

it('五种新窗口的真人时限与超时代答均指向对应座位', () => {
  const s = afterSetup();
  const [victimID, shooterID] = s.G.playerOrder as [string, string];
  const master = s.G.dreamMasterID;
  const rows: [Partial<SetupState>, string, string][] = [
    [
      { pendingKillHandover: { victimID, killerID: shooterID, count: 2 } },
      victimID,
      'respondKillHandover',
    ],
    [
      { pendingNightmareUnlock: { playerID: victimID, layer: 1, nightmareId: 'nightmare_echo' } },
      victimID,
      'respondNightmareUnlock',
    ],
    [
      {
        pendingNightmareParams: { activatorID: victimID, layer: 1, nightmareId: 'nightmare_echo' },
      },
      master,
      'resolveNightmareParams',
    ],
    [
      { pendingChessTranspose: { layer: 1, openerID: victimID, fromUnlock: true } },
      master,
      'respondChessTranspose',
    ],
    [
      {
        pendingShootSkillChoice: {
          kind: 'scorpius',
          shooterID,
          targetPlayerID: victimID,
          roll: null,
          resume: { purpose: 'imperial', shooterID, targetID: victimID },
        },
      },
      shooterID,
      'respondShootSkillChoice',
    ],
  ];
  for (const [patch, playerID, move] of rows) {
    const pending = { ...s, G: { ...s.G, ...patch } };
    expect(planNext(pending, [playerID], timing), move).toEqual({
      kind: 'deadline',
      delayMs: timing.pendingTimeoutMs,
    });
    expect(timeoutAction(pending), move).toMatchObject({ playerID, move });
  }
});
