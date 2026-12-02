// 本地对局会话测试：不依赖 Worker / Comlink / DOM，直接驱动会话类

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AutoAction } from '@icgame/bot';
import { sendToLimbo } from '@icgame/game-engine';
import { DICE_ROLL_TIMEOUT_MS, HAND_LIMIT } from '@icgame/game-engine/config';
import {
  ARIES_GRACE_MS,
  EVENT_LOG_LIMIT,
  LocalMatchSession,
  MAX_CONSECUTIVE_REJECTS,
  buildMatchSeed,
  restoreMatchState,
} from './localMatchSession.js';

// 只替换 nextAutoAction，其余导出保持真实实现；override 为 null 时走真实判定
const hooks = vi.hoisted(() => ({
  override: null as null | (() => AutoAction | null),
}));

vi.mock('@icgame/bot', async (importActual) => {
  const actual = await importActual<typeof import('@icgame/bot')>();
  return {
    ...actual,
    nextAutoAction: (...args: Parameters<typeof actual.nextAutoAction>) =>
      hooks.override ? hooks.override() : actual.nextAutoAction(...args),
  };
});

afterEach(() => {
  hooks.override = null;
});

const HUMAN = '0';
const MAX_STEPS = 20000;

/**
 * 会话机制的用例不关心 Bot 出牌：缺省关闭 Bot 出牌策略，避免真人被动收到应答窗口、
 * 让「自动循环停下就是轮到真人回合」的前提不成立。Bot 出牌自己的用例显式打开。
 */
function makeSession(playerCount = 5, seed = 'sess', botPlaysCards = false): LocalMatchSession {
  return new LocalMatchSession({ playerCount, seed, botPlaysCards, now: () => 1000 });
}

/** 掷骰闸门在等真人：模拟及时点击的真人，立刻掷 */
function rollIfAwaited(session: LocalMatchSession): boolean {
  const gate = session.view().G.pendingDiceRoll;
  if (!gate || !gate.rollers.includes(HUMAN) || gate.rolled.includes(HUMAN)) return false;
  return session.humanMove('rollDice', []).ok;
}

/** 一直 step，直到不再继续调度；途中轮到真人掷骰就替真人掷；返回被拒的步数 */
function runUntilIdle(session: LocalMatchSession): number {
  let rejected = 0;
  for (let i = 0; i < MAX_STEPS; i++) {
    const r = session.step();
    if (!r.ok) rejected++;
    if (r.waiting && rollIfAwaited(session)) continue;
    if (
      !r.continue ||
      (r.waiting && session.view().G.turnPhase === 'draw' && !session.view().G.pendingDiceRoll)
    )
      return rejected;
  }
  throw new Error('自动循环没有停下');
}

/** 最简单的真人策略：按当前小阶段给出一个 move */
function humanPolicy(session: LocalMatchSession): { move: string; args: unknown[] } {
  const { G } = session.view();
  switch (G.turnPhase) {
    case 'draw':
      return { move: 'doDraw', args: [] };
    case 'action':
      return { move: 'endActionPhase', args: [] };
    default: {
      const hand = G.players[HUMAN]?.hand ?? [];
      if (hand.length > HAND_LIMIT) {
        return { move: 'doDiscard', args: [hand.slice(0, hand.length - HAND_LIMIT)] };
      }
      return { move: 'skipDiscard', args: [] };
    }
  }
}

describe('buildMatchSeed', () => {
  it('同一个 matchID 在不同时间得到不同种子，重开不会重复同一局', () => {
    expect(buildMatchSeed('room-1', 1000)).not.toBe(buildMatchSeed('room-1', 1001));
  });

  it('同一个 matchID 与时间得到相同种子', () => {
    expect(buildMatchSeed('room-1', 1000)).toBe(buildMatchSeed('room-1', 1000));
  });

  it('没有 matchID 时以 local- 开头', () => {
    expect(buildMatchSeed(undefined, 1000).startsWith('local-')).toBe(true);
  });

  it('带 matchID 时以 matchID 开头', () => {
    expect(buildMatchSeed('room-1', 1000).startsWith('room-1-')).toBe(true);
  });
});

describe('LocalMatchSession', () => {
  it('建局后自动走出布置阶段，在真人的抽牌阶段停下', () => {
    const session = makeSession();
    expect(session.view().ctx.phase).toBe('setup');

    const rejected = runUntilIdle(session);

    const { G, ctx } = session.view();
    expect(rejected).toBe(0);
    expect(ctx.phase).not.toBe('setup');
    expect(ctx.currentPlayer).toBe(HUMAN);
    expect(G.turnPhase).toBe('draw');
    // 停下之后再 step：没有可执行的动作
    const r = session.step();
    expect(r.action).toBeNull();
    expect(r.continue).toBe(true);
    expect(r.waiting).toBe(true);
  });

  it('真人抽牌、结束行动、弃牌都被接受，之后 Bot 走完回合并回到真人', () => {
    const session = makeSession();
    runUntilIdle(session);
    const firstTurn = session.view().ctx.turn;

    for (let i = 0; i < 3; i++) {
      const { move, args } = humanPolicy(session);
      const r = session.humanMove(move, args);
      expect(r, `${move}: ${r.reason ?? ''}`).toMatchObject({ ok: true });
    }
    expect(session.view().ctx.currentPlayer).not.toBe(HUMAN);

    expect(runUntilIdle(session)).toBe(0);
    const { ctx, G } = session.view();
    expect(ctx.currentPlayer).toBe(HUMAN);
    expect(G.turnPhase).toBe('draw');
    expect(ctx.turn).toBeGreaterThan(firstTurn);
  });

  it('不是真人回合时，真人发 doDraw 被拒且状态不变', () => {
    const session = makeSession();
    // 刚建局是布置阶段，不是抽牌阶段
    const before = JSON.stringify(session.view());
    const r = session.humanMove('doDraw', []);
    expect(r.ok).toBe(false);
    expect(r.reason).toBeTruthy();
    // reason 是运行器的拒绝码，说明文字另放在 detail
    expect(['unknown_move', 'game_over', 'not_active', 'invalid_move', 'move_error']).toContain(
      r.reason,
    );
    expect(r.detail).toBeTruthy();
    expect(JSON.stringify(session.view())).toBe(before);

    // 走到真人回合，真人结束回合后轮到 Bot：此时真人再发 doDraw 同样被拒
    runUntilIdle(session);
    for (let i = 0; i < 3; i++) {
      const { move, args } = humanPolicy(session);
      session.humanMove(move, args);
    }
    expect(session.view().ctx.currentPlayer).not.toBe(HUMAN);
    const mid = JSON.stringify(session.view());
    expect(session.humanMove('doDraw', []).ok).toBe(false);
    expect(JSON.stringify(session.view())).toBe(mid);
  });

  it('同一个种子两次建局，走相同的步骤，view() 相同', () => {
    const run = (): unknown => {
      const session = makeSession(6, 'repeat');
      runUntilIdle(session);
      for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 3; i++) {
          const { move, args } = humanPolicy(session);
          session.humanMove(move, args);
        }
        runUntilIdle(session);
      }
      return session.view();
    };
    expect(run()).toEqual(run());
  });

  it('不同种子的局面不同', () => {
    const a = makeSession(5, 'seed-a');
    const b = makeSession(5, 'seed-b');
    runUntilIdle(a);
    runUntilIdle(b);
    expect(JSON.stringify(a.view().G)).not.toBe(JSON.stringify(b.view().G));
  });

  it('真人用最简策略打完整局：能到终局，没有任何自动动作被拒', () => {
    const session = makeSession(5, 'full-game');
    let autoRejected = 0;
    let humanRejected = 0;
    for (let guard = 0; guard < MAX_STEPS; guard++) {
      if (session.view().ctx.gameover !== undefined) break;
      const r = session.step();
      if (!r.ok) autoRejected++;
      if (r.continue && !(r.waiting && session.view().drawDeadlineAt !== null)) continue;
      // 自动循环停下：轮到真人
      const { move, args } = humanPolicy(session);
      if (!session.humanMove(move, args).ok) humanRejected++;
    }
    expect(session.view().ctx.gameover).toBeDefined();
    expect(autoRejected).toBe(0);
    expect(humanRejected).toBe(0);
  });

  it('同一个动作连续被拒达到上限后停止继续调度，直到有 move 被接受', () => {
    const session = makeSession();
    // 一个必然被拒的动作：布置阶段里没有这个 move
    hooks.override = () => ({ playerID: '0', move: 'noSuchMove', args: [], why: '测试用' });

    for (let i = 1; i < MAX_CONSECUTIVE_REJECTS; i++) {
      const r = session.step();
      expect(r.ok).toBe(false);
      expect(r.continue).toBe(true);
    }
    const third = session.step();
    expect(third.ok).toBe(false);
    expect(third.continue).toBe(false);
    // 保持为 false
    expect(session.step().continue).toBe(false);

    // 有 move 被接受之后恢复：真实判定下 completeSetup 被接受
    hooks.override = null;
    const accepted = session.step();
    expect(accepted.ok).toBe(true);
    expect(accepted.continue).toBe(true);
  });

  it('被拒计数在 move 被接受后清零', () => {
    const session = makeSession();
    hooks.override = () => ({ playerID: '0', move: 'noSuchMove', args: [], why: '测试用' });
    for (let i = 1; i < MAX_CONSECUTIVE_REJECTS; i++) session.step();
    hooks.override = null;
    expect(session.step().ok).toBe(true);
    // 重新开始计数：再被拒 MAX-1 次仍然继续
    hooks.override = () => ({ playerID: '0', move: 'noSuchMove', args: [], why: '测试用' });
    for (let i = 1; i < MAX_CONSECUTIVE_REJECTS; i++) {
      expect(session.step().continue).toBe(true);
    }
  });

  it('真人的 move 被接受也会解除停止状态', () => {
    const session = makeSession();
    const bad = (): AutoAction => ({ playerID: '0', move: 'noSuchMove', args: [], why: '测试用' });
    hooks.override = bad;
    for (let i = 0; i < MAX_CONSECUTIVE_REJECTS; i++) session.step();
    expect(session.step().continue).toBe(false);

    // 布置阶段回合主人是真人 0，由真人完成布置
    expect(session.humanMove('completeSetup', []).ok).toBe(true);
    // 计数已清零：再被拒 1 次仍应继续调度
    const r = session.step();
    expect(r.ok).toBe(false);
    expect(r.continue).toBe(true);
  });

  it('view() 返回公开视图、版本号和抽牌截止，不含随机数状态', () => {
    const session = makeSession();
    runUntilIdle(session);
    const view = session.view();
    expect(Object.keys(view).sort()).toEqual(['G', 'ctx', 'drawDeadlineAt', 'stateID']);
    expect(JSON.stringify(view)).not.toContain('rngState');
  });

  it('view() 给出的是座位 0 的视图：没有种子与牌库顺序，他人手牌被隐去', () => {
    const session = makeSession(5, 'view-seat0');
    runUntilIdle(session);
    const view = session.view();
    const G = view.G as unknown as {
      rngSeed?: unknown;
      deck: { cards?: unknown; cardCount: unknown };
      players: Record<string, { hand: unknown; handCount: unknown }>;
    };
    expect('rngSeed' in G).toBe(false);
    expect(G.deck.cards).toBeUndefined();
    expect(typeof G.deck.cardCount).toBe('number');
    for (const [id, p] of Object.entries(G.players)) {
      expect(typeof p.handCount).toBe('number');
      if (id === HUMAN) expect(Array.isArray(p.hand)).toBe(true);
      else expect(p.hand).toBeNull();
    }
    expect(JSON.stringify(view)).not.toContain('rngSeed');
  });
});

/** 测试里直接改会话内部的完整状态（只在测试里这样做） */
function patchState(session: LocalMatchSession, patch: Record<string, unknown>): void {
  const inner = session as unknown as { state: { G: Record<string, unknown> } };
  inner.state = { ...inner.state, G: { ...inner.state.G, ...patch } } as typeof inner.state;
}

/** 走到 Bot 的回合里（真人抽牌、结束行动、弃牌后 Bot 刚开始行动） */
function intoBotTurn(session: LocalMatchSession): void {
  runUntilIdle(session);
  for (let i = 0; i < 6; i++) {
    const { move, args } = humanPolicy(session);
    expect(session.humanMove(move, args).ok).toBe(true);
    if (session.view().G.currentPlayerID !== HUMAN) return;
  }
  throw new Error('没有走到 Bot 的回合');
}

describe('LocalMatchSession · 轮到真人应答时不代答', () => {
  it('真人是天秤的目标：自动循环停下等真人，真人分牌后被接受', () => {
    const session = makeSession();
    runUntilIdle(session);
    const hand = session.view().G.players[HUMAN]!.hand as string[];
    patchState(session, {
      pendingLibra: { bonderPlayerID: '1', targetPlayerID: HUMAN, split: null },
    });
    const r = session.step();
    expect(r.action).toBeNull();
    expect(r.continue).toBe(false);
    expect(r.waiting).toBeUndefined();
    expect(session.view().G.pendingLibra).not.toBeNull();

    expect(session.humanMove('resolveLibraSplit', [hand, []]).ok).toBe(true);
    expect(session.view().G.pendingLibra?.split).not.toBeNull();
  });

  it('真人是被 SHOOT 的目标 / 处女：同样等真人，不代答', () => {
    const session = makeSession();
    runUntilIdle(session);
    patchState(session, {
      pendingVirgoChoice: { virgoID: HUMAN, triggerRoll: 6, shooterID: '1' },
    });
    expect(session.step().action).toBeNull();
    expect(session.humanMove('respondVirgoPerfect', ['skip']).ok).toBe(true);
    expect(session.view().G.pendingVirgoChoice).toBeNull();
  });

  it('对 Bot 座位的待应答仍由 Bot 代答', () => {
    const session = makeSession();
    runUntilIdle(session);
    patchState(session, {
      pendingVirgoChoice: { virgoID: '2', triggerRoll: 6, shooterID: HUMAN },
    });
    const r = session.step();
    expect(r.action).toMatchObject({ playerID: '2', move: 'respondVirgoPerfect' });
    expect(r.ok).toBe(true);
  });
});

describe('LocalMatchSession · 黑洞·吞噬 / 达尔文·淘汰 / 雅典娜·急智的应答', () => {
  /** 把某个座位的手牌改成指定的牌（只在测试里这样做） */
  function setHands(session: LocalMatchSession, hands: Record<string, string[]>): void {
    const inner = session as unknown as {
      state: { G: { players: Record<string, Record<string, unknown>> } };
    };
    const players = { ...inner.state.G.players };
    for (const [id, hand] of Object.entries(hands)) players[id] = { ...players[id]!, hand };
    patchState(session, { players });
  }

  it('黑洞·吞噬：名单里的 Bot 先代交，只剩真人时停下等真人，真人交牌后结束抽牌阶段', () => {
    const session = makeSession();
    runUntilIdle(session);
    // 构造：座位 1 是黑洞、回合主人、抽牌阶段；真人与座位 2 都在同层且有手牌
    setHands(session, {
      '1': ['action_kick'],
      '2': ['action_unlock', 'action_kick'],
      [HUMAN]: ['action_shoot', 'action_kick'],
    });
    const inner = session as unknown as {
      state: {
        G: Record<string, unknown> & { players: Record<string, Record<string, unknown>> };
        ctx: Record<string, unknown>;
      };
    };
    const layerOf = inner.state.G.players[HUMAN]!.currentLayer;
    const players = { ...inner.state.G.players };
    for (const id of ['1', '2'])
      players[id] = { ...players[id]!, currentLayer: layerOf, isAlive: true };
    players['1'] = { ...players['1']!, characterId: 'thief_black_hole' };
    const layers = Object.fromEntries(
      Object.entries(inner.state.G.layers as Record<string, Record<string, unknown>>).map(
        ([k, l]) => [
          k,
          {
            ...l,
            playersInLayer: Object.keys(players).filter(
              (id) => players[id]!.currentLayer === l.layer,
            ),
          },
        ],
      ),
    );
    patchState(session, {
      players,
      layers,
      turnPhase: 'draw',
      currentPlayerID: '1',
      pendingBlackHoleLevy: { blackHoleID: '1', waiting: [HUMAN, '2'] },
    });
    inner.state = {
      ...inner.state,
      ctx: { ...inner.state.ctx, currentPlayer: '1' },
    } as typeof inner.state;

    const first = session.step();
    expect(first.action).toMatchObject({ playerID: '2', move: 'respondBlackHoleLevy' });
    expect(first.ok).toBe(true);
    const wait = session.step();
    expect(wait.action).toBeNull();
    expect(wait.continue).toBe(false);
    expect(session.view().G.pendingBlackHoleLevy?.waiting).toEqual([HUMAN]);

    expect(session.humanMove('respondBlackHoleLevy', ['action_shoot']).ok).toBe(true);
    const done = session.view().G;
    expect(done.pendingBlackHoleLevy).toBeNull();
    expect(done.turnPhase).toBe('action');
  });

  it('达尔文·淘汰：真人是达尔文时停下等真人选牌；Bot 达尔文由 Bot 代选', () => {
    const session = makeSession();
    runUntilIdle(session);
    setHands(session, { [HUMAN]: ['action_kick', 'action_unlock', 'action_shoot'] });
    const human = session.view().G.players[HUMAN]!.hand as string[];
    patchState(session, { turnPhase: 'action', pendingDarwinReturn: { playerID: HUMAN } });
    const r = session.step();
    expect(r.action).toBeNull();
    expect(r.continue).toBe(false);
    expect(session.humanMove('respondDarwinReturn', [human.slice(0, 2)]).ok).toBe(true);
    expect(session.view().G.pendingDarwinReturn).toBeNull();

    const bot = makeSession();
    runUntilIdle(bot);
    setHands(bot, { '2': ['action_kick', 'action_unlock', 'action_shoot'] });
    patchState(bot, { turnPhase: 'action', pendingDarwinReturn: { playerID: '2' } });
    const s = bot.step();
    expect(s.action).toMatchObject({ playerID: '2', move: 'respondDarwinReturn' });
  });

  it('雅典娜·急智：真人是雅典娜时停下等真人（可以放弃）；Bot 雅典娜由 Bot 代为放弃', () => {
    const session = makeSession();
    runUntilIdle(session);
    patchState(session, {
      turnPhase: 'action',
      pendingAthenaWit: {
        athenaID: HUMAN,
        userID: '1',
        cardId: 'action_kick',
        move: 'playKick',
        args: ['action_kick', HUMAN],
      },
    });
    expect(session.step().action).toBeNull();

    const bot = makeSession();
    runUntilIdle(bot);
    patchState(bot, {
      turnPhase: 'action',
      pendingAthenaWit: {
        athenaID: '2',
        userID: HUMAN,
        cardId: 'action_kick',
        move: 'playKick',
        args: ['action_kick', '2'],
      },
    });
    expect(bot.step().action).toMatchObject({
      playerID: '2',
      move: 'respondAthenaWit',
      args: [null],
    });
  });
});

describe('LocalMatchSession · 土星·律令', () => {
  const pending = (masterID: string, userID: string) => ({
    turnPhase: 'action' as const,
    pendingSaturnDecree: {
      masterID,
      userID,
      cardId: 'action_kick' as never,
      move: 'playKick',
      args: ['action_kick', masterID],
    },
  });

  it('真人是梦主时停下等真人（可以不抵消）；Bot 梦主缺省不抵消，由 Bot 代为放过', () => {
    const session = makeSession();
    runUntilIdle(session);
    // 把本地真人座位当作梦主：停下等真人
    patchState(session, { dreamMasterID: HUMAN, ...pending(HUMAN, '1') });
    expect(session.step().action).toBeNull();

    const bot = makeSession();
    runUntilIdle(bot);
    const botMaster = bot.snapshot().G.dreamMasterID;
    const other = bot.snapshot().G.playerOrder.find((id) => id !== botMaster && id !== HUMAN)!;
    patchState(bot, pending(botMaster, other));
    expect(botMaster).not.toBe(HUMAN);
    expect(bot.step().action).toMatchObject({
      playerID: botMaster,
      move: 'respondSaturnDecree',
      args: [null],
    });
  });
});

describe('LocalMatchSession · 真人白羊的宽限期', () => {
  it('Bot 的回合里真人白羊有选择：宽限期内先等，到点后继续；真人处理后立即解除', () => {
    let clock = 1_000;
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'aries-grace',
      botPlaysCards: false,
      now: () => clock,
    });
    intoBotTurn(session);
    patchState(session, { pendingAriesChoice: { ariesID: HUMAN, victimLayer: 1, victimID: '1' } });

    const waiting = session.step();
    expect(waiting).toMatchObject({ action: null, continue: true, waiting: true });
    clock += ARIES_GRACE_MS - 1;
    expect(session.step().waiting).toBe(true);
    clock += 1;
    const resumed = session.step();
    expect(resumed.action).not.toBeNull();
    expect(resumed.waiting).toBeUndefined();
  });

  it('击杀同时触发交牌与真人白羊时，Bot 先交牌，再进入白羊宽限期', () => {
    const session = makeSession();
    intoBotTurn(session);
    const G = session.snapshot().G;
    const victim = G.playerOrder.find(
      (seat) => seat !== HUMAN && G.players[seat]!.hand.length >= 2,
    )!;
    patchState(session, {
      pendingKillHandover: { victimID: victim, killerID: HUMAN, count: 2 },
      pendingAriesChoice: { ariesID: HUMAN, victimLayer: 1, victimID: victim },
    });
    expect(session.step()).toMatchObject({
      ok: true,
      action: { move: 'respondKillHandover', playerID: victim },
    });
    expect(session.step()).toMatchObject({ action: null, waiting: true });
  });

  it('回合主人就是真人时不等；没有白羊选择时不等', () => {
    const session = makeSession();
    runUntilIdle(session);
    expect(session.humanMove('doDraw', []).ok).toBe(true);
    patchState(session, { pendingAriesChoice: { ariesID: HUMAN, victimLayer: 1, victimID: '1' } });
    expect(session.step().waiting).toBeUndefined();
    patchState(session, { pendingAriesChoice: null });
    expect(session.step().waiting).toBeUndefined();
  });
});

describe('LocalMatchSession · 掷骰闸门的时限', () => {
  const gate = (rollers: string[], id = 1) => ({
    pendingDiceRoll: {
      id,
      purpose: 'geminiSync' as const,
      by: null,
      target: null,
      rollers,
      rolled: [],
      resume: { purpose: 'geminiSync' as const, playerID: rollers[0]! },
    },
  });

  it('只剩真人没掷：时限内先等，到点后以真人的名义代掷', () => {
    let clock = 1_000;
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'dice-grace',
      botPlaysCards: false,
      now: () => clock,
    });
    intoBotTurn(session);
    patchState(session, gate([HUMAN]));
    expect(session.step()).toMatchObject({ action: null, continue: true, waiting: true });
    clock += DICE_ROLL_TIMEOUT_MS - 1;
    expect(session.step().waiting).toBe(true);
    clock += 1;
    const rolled = session.step();
    expect(rolled.action).toMatchObject({ playerID: HUMAN, move: 'rollDice' });
    expect(session.snapshot().G.pendingDiceRoll).toBeNull();
  });

  it('换了一道闸门就重新计时', () => {
    let clock = 1_000;
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'dice-grace-2',
      botPlaysCards: false,
      now: () => clock,
    });
    intoBotTurn(session);
    patchState(session, gate([HUMAN]));
    session.step();
    clock += DICE_ROLL_TIMEOUT_MS - 1;
    patchState(session, gate([HUMAN], 2));
    expect(session.step().waiting).toBe(true);
    clock += 1;
    expect(session.step().waiting).toBe(true);
  });
});

describe('LocalMatchSession · Bot 的节奏', () => {
  it('Bot 的每一步至少与上一步落地相隔 botStepMs；没到点时只等不动', () => {
    let clock = 10_000;
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'pace',
      botPlaysCards: false,
      botStepMs: 800,
      now: () => clock,
    });
    // 建局之后的第一步也要等满一档
    expect(session.step()).toMatchObject({ action: null, continue: true, waiting: true });
    clock += 799;
    expect(session.step().waiting).toBe(true);
    clock += 1;
    const first = session.step();
    expect(first.action).not.toBeNull();
    // 紧接着的下一步又要等
    const next = session.step();
    if (next.continue) expect(next.waiting).toBe(true);
  });

  it('真人刚出过 move，Bot 也要隔一档再动', () => {
    let clock = 0;
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'pace-human',
      botPlaysCards: false,
      now: () => clock,
    });
    runUntilIdle(session);
    // 轮到真人：之后才打开节奏，模拟真人出牌
    const paced = new LocalMatchSession({
      playerCount: 5,
      seed: 'ignored',
      botPlaysCards: false,
      botStepMs: 800,
      now: () => clock,
      restoredState: session.snapshot(),
    });
    // 真人走完自己的回合（抽牌 → 结束出牌 → 弃牌），下一步就该 Bot 动了
    while (paced.view().G.currentPlayerID === HUMAN) {
      const { move, args } = humanPolicy(paced);
      expect(paced.humanMove(move, args).ok).toBe(true);
    }
    clock += 500;
    expect(paced.step().waiting).toBe(true);
    clock += 300;
    expect(paced.step().action).not.toBeNull();
  });

  it('缺省不限节奏（端到端用 botpace=fast 时 Worker 也传 0）', () => {
    const session = makeSession();
    const r = session.step();
    expect(r.waiting).toBeUndefined();
    expect(r.action).not.toBeNull();
  });
});

describe('LocalMatchSession · 存档与恢复', () => {
  it('快照经 JSON 往返后恢复，视图与原会话一致，并能继续走下去', () => {
    const original = makeSession(5, 'save-1');
    runUntilIdle(original);
    original.humanMove('doDraw', []);
    const beforeView = original.view();

    const raw = JSON.parse(JSON.stringify(original.snapshot())) as unknown;
    const restored = new LocalMatchSession({
      playerCount: 5,
      seed: 'ignored-on-restore',
      botPlaysCards: false,
      restoredState: restoreMatchState(raw),
    });
    expect(restored.view()).toEqual(beforeView);

    // 两边继续走相同的步骤，结果相同（随机状态随快照一起恢复）
    runUntilIdle(original);
    runUntilIdle(restored);
    original.humanMove('endActionPhase', []);
    restored.humanMove('endActionPhase', []);
    runUntilIdle(original);
    runUntilIdle(restored);
    expect(restored.view()).toEqual(original.view());
  });

  it('快照含完整状态，但会话的 view() 仍然只给按座位裁剪的视图', () => {
    const session = makeSession(4, 'save-2');
    runUntilIdle(session);
    expect(JSON.stringify(session.snapshot())).toContain('rngState');
    expect(JSON.stringify(session.view())).not.toContain('rngState');
  });

  it('恢复的状态不是合法快照时抛错', () => {
    expect(() => restoreMatchState('oops')).toThrow();
    expect(() => restoreMatchState({ G: {} })).toThrow();
    expect(() => restoreMatchState(null)).toThrow();
  });

  it('恢复的状态里没有真人座位时抛错', () => {
    const state = JSON.parse(JSON.stringify(makeSession(4, 'save-3').snapshot())) as {
      ctx: { playOrder: string[]; currentPlayer: string };
    };
    state.ctx.playOrder = state.ctx.playOrder.filter((p) => p !== HUMAN);
    state.ctx.currentPlayer = state.ctx.playOrder[0]!;
    expect(() => LocalMatchSession.fromSnapshot(state, { playerCount: 4, seed: 'x' })).toThrow();
  });
});

describe('LocalMatchSession · Bot 出牌', () => {
  /** 轮到 Bot 座位出牌：它在第 2 层、手里有解封，各层心锁大于 0；真人在别处 */
  function botActionTurn(options: { botPlaysCards?: boolean } = {}): {
    session: LocalMatchSession;
    bot: string;
  } {
    // 先用安静的 Bot 走到 Bot 的回合，再按需要打开出牌策略
    const session = new LocalMatchSession({
      playerCount: 5,
      seed: 'bot-play',
      botPlaysCards: false,
    });
    intoBotTurn(session);
    (session as unknown as { botPlaysCards: boolean }).botPlaysCards =
      options.botPlaysCards ?? true;
    const G = session.snapshot().G;
    const bot = G.currentPlayerID;
    expect(bot).not.toBe(HUMAN);
    const players = { ...G.players };
    for (const id of G.playerOrder) {
      players[id] = { ...players[id]!, hand: [], currentLayer: 1 as never };
    }
    players[bot] = { ...players[bot]!, hand: ['action_unlock'] as never, currentLayer: 2 as never };
    const layers = { ...G.layers };
    for (const n of [1, 2, 3, 4] as const) {
      layers[n] = {
        ...layers[n]!,
        heartLockValue: 3,
        playersInLayer: G.playerOrder.filter((id) => players[id]!.currentLayer === n),
      };
    }
    patchState(session, { players, layers, turnPhase: 'action', playedCardsThisTurn: [] });
    return { session, bot };
  }

  it('Bot 座位在自己回合的出牌阶段会打牌', () => {
    const { session, bot } = botActionTurn();
    // 梦主是土星时出牌前会多一个律令窗口，但打出的第一步仍是这张牌
    const r = session.step();
    expect(r.ok).toBe(true);
    expect(r.action).toMatchObject({ playerID: bot, move: 'playUnlock' });
    expect(r.action?.why).toContain('解封');
  });

  it('关闭出牌策略后只结束出牌阶段', () => {
    const { session, bot } = botActionTurn({ botPlaysCards: false });
    expect(session.step().action).toMatchObject({ playerID: bot, move: 'endActionPhase' });
  });

  it('共享窗口内其他 Bot 独立响应，留下真人自己决定是否放弃', () => {
    const { session } = botActionTurn();
    patchState(session, {
      players: {
        ...session.snapshot().G.players,
        [HUMAN]: { ...session.snapshot().G.players[HUMAN]!, hand: ['action_unlock'] as never },
      },
    });
    const played = session.step();
    expect(played.action?.move).toBe('playUnlock');
    const responders = session.view().G.pendingResponseWindow!.responders;
    expect(responders).toContain(HUMAN);
    for (const playerID of responders.filter((id) => id !== HUMAN)) {
      expect(session.step().action).toMatchObject({ move: 'passResponse', playerID });
    }
    expect(session.step()).toMatchObject({ action: null, continue: false });
    expect(session.view().G.pendingResponseWindow!.responded).not.toContain(HUMAN);
    expect(session.humanMove('passResponse', []).ok).toBe(true);
    expect(session.view().G.pendingResponseWindow).toBeNull();
  });

  it('迷失层里的 Bot 座位会复活自己；关闭 Bot 策略时只结束出牌阶段', () => {
    for (const policy of [true, false]) {
      const { session, bot } = botActionTurn();
      (session as unknown as { botPlaysCards: boolean }).botPlaysCards = policy;
      const G = session.snapshot().G;
      const limbo = sendToLimbo(G, bot);
      patchState(session, {
        players: {
          ...limbo.players,
          [bot]: { ...limbo.players[bot]!, hand: ['action_kick', 'action_graft'] as never },
        },
        layers: limbo.layers,
      });
      expect(session.step().action).toMatchObject({
        playerID: bot,
        move: policy ? 'playRevive' : 'endActionPhase',
      });
    }
  });

  /** 真人对自己面前的待应答事项给一个最简答复；没有待应答返回 false */
  function answerPending(session: LocalMatchSession): boolean {
    if (rollIfAwaited(session)) return true;
    const G = session.view().G;
    if (G.pendingKillHandover?.victimID === HUMAN) {
      return session.humanMove('respondKillHandover', [
        G.players[HUMAN]!.hand!.slice(0, G.pendingKillHandover.count),
      ]).ok;
    }
    if (G.pendingShootSkillChoice?.shooterID === HUMAN)
      return session.humanMove('respondShootSkillChoice', [false]).ok;
    if (G.pendingChessTranspose && G.dreamMasterID === HUMAN)
      return session.humanMove('respondChessTranspose', []).ok;
    if (G.pendingAriesChoice?.ariesID === HUMAN)
      return session.humanMove('playAriesStardustDiscard', []).ok;
    const w = G.pendingResponseWindow;
    if (w && w.responders.includes(HUMAN) && !w.responded.includes(HUMAN)) {
      return session.humanMove('passResponse', []).ok;
    }
    if (G.pendingShootResponse?.targetPlayerID === HUMAN) {
      const move =
        G.pendingShootResponse.responseType === 'terrorist'
          ? 'respondTerroristAccept'
          : 'respondShootPass';
      return session.humanMove(move, []).ok;
    }
    if (G.pendingSaturnDecree?.masterID === HUMAN) {
      return session.humanMove('respondSaturnDecree', [null]).ok;
    }
    if (G.pendingAthenaWit?.athenaID === HUMAN) {
      return session.humanMove('respondAthenaWit', [null]).ok;
    }
    return false;
  }

  /** Bot 盗梦者打出解封，Bot 梦主手里有解封：返回依次发出的自动动作（真人遇到窗口就放弃） */
  function unlockExchange(respondWithPolicy: boolean): { moves: string[]; master: string } {
    const { session, bot } = botActionTurn();
    const G = session.snapshot().G;
    const master = G.dreamMasterID;
    expect(master).not.toBe(HUMAN);
    expect(bot).not.toBe(master);
    patchState(session, {
      players: {
        ...G.players,
        [master]: { ...G.players[master]!, hand: ['action_unlock'] as never },
      },
    });
    const moves: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = session.step();
      if (r.action) {
        moves.push(`${r.action.playerID}:${r.action.move}`);
        // 打出解封之后，按需要关闭 Bot 策略：此后的应答只会放弃
        if (!respondWithPolicy) {
          (session as unknown as { botPlaysCards: boolean }).botPlaysCards = false;
        }
      } else if (session.view().G.pendingResponseWindow !== null) {
        session.humanMove('passResponse', []);
      }
      if (moves.length > 0 && session.view().G.pendingResponseWindow === null) break;
    }
    return { moves, master };
  }

  it('Bot 梦主抵消 Bot 盗梦者的解封；关闭 Bot 策略时只放弃', () => {
    const on = unlockExchange(true);
    expect(on.moves).toContain(`${on.master}:respondCancelUnlock`);
    const off = unlockExchange(false);
    expect(off.moves.join(',')).not.toContain('respondCancelUnlock');
    expect(off.moves).toContain(`${off.master}:passResponse`);
    expect(on.moves[0]).toContain('playUnlock');
  });

  it('整局本地对局里 Bot 出牌后能打到终局：真人答完应答继续，没有被拒的自动动作', () => {
    const session = makeSession(6, 'bot-play-full', true);
    let rejected = 0;
    let humanPassed = 0;
    for (let i = 0; i < MAX_STEPS && session.view().ctx.gameover === undefined; i++) {
      const r = session.step();
      if (!r.ok) rejected++;
      if (r.waiting && answerPending(session)) {
        humanPassed++;
        continue;
      }
      if (r.continue && !(r.waiting && session.view().drawDeadlineAt !== null)) continue;
      if (answerPending(session)) {
        humanPassed++;
        continue;
      }
      const view = session.view();
      if (view.ctx.currentPlayer !== HUMAN) {
        throw new Error(`自动循环停在 Bot 回合，没有待真人应答的事项：${view.G.turnPhase}`);
      }
      const { move, args } = humanPolicy(session);
      const res = session.humanMove(move, args);
      if (!res.ok) throw new Error(`真人 move 被拒绝：${move} ${res.detail}`);
    }
    expect(rejected).toBe(0);
    expect(session.view().ctx.gameover).toBeDefined();
    // 真人确实收到过 Bot 出牌引来的应答
    expect(humanPassed).toBeGreaterThan(0);
  });
});

describe('LocalMatchSession · 事件', () => {
  it('每一步的事件按真人座位裁剪后记下，eventsSince 只给更新的批次', () => {
    const session = makeSession();
    const start = session.view().stateID;
    expect(session.eventsSince(start)).toEqual([]);
    session.step();
    session.step();
    const batches = session.eventsSince(start);
    expect(batches.length).toBeGreaterThan(0);
    for (const b of batches) {
      expect(b.stateID).toBeGreaterThan(start);
      for (const ev of b.events) {
        // 别人抽到哪几张牌是秘密：真人只看得到张数
        if (ev.secret) expect(ev.secret.to).toContain(HUMAN);
      }
    }
    const last = batches.at(-1)!.stateID;
    expect(session.eventsSince(last)).toEqual([]);
  });

  it('真人的 move 也记事件', () => {
    const session = makeSession();
    runUntilIdle(session);
    const before = session.view().stateID;
    const { move, args } = humanPolicy(session);
    expect(session.humanMove(move, args).ok).toBe(true);
    expect(session.eventsSince(before).length).toBe(1);
  });

  it('只留最近一段，旧的丢掉', () => {
    const session = makeSession(5, 'log-cap');
    for (let i = 0; i < EVENT_LOG_LIMIT + 20; i++) {
      const r = session.step();
      if (r.waiting && rollIfAwaited(session)) continue;
      if (!r.continue || r.waiting) {
        const { move, args } = humanPolicy(session);
        session.humanMove(move, args);
      }
    }
    expect(session.eventsSince(-1).length).toBeLessThanOrEqual(EVENT_LOG_LIMIT);
    expect(session.history().batches.length).toBeGreaterThan(EVENT_LOG_LIMIT);
    expect(session.history().complete).toBe(true);
    expect(JSON.stringify(session.history())).not.toContain('"secret"');
  });
});

describe('真人抽牌时限', () => {
  it('小丑的抽牌选择保留 30 秒，到期正常抽牌，手动发动技能则取消自动抽牌', () => {
    const initial = makeSession();
    runUntilIdle(initial);
    const restoredState = initial.snapshot();
    restoredState.G.players[HUMAN]!.characterId = 'thief_joker';
    let now = 1_000;
    const options = { playerCount: 5, seed: 'joker-draw', restoredState, now: () => now };
    const session = new LocalMatchSession(options);
    const manual = new LocalMatchSession(options);
    expect(session.view().drawDeadlineAt).toBe(31_000);
    now = 30_999;
    expect(session.step().action).toBeNull();
    expect(manual.humanMove('playJokerGamble', []).ok).toBe(true);
    expect(manual.view().drawDeadlineAt).toBeNull();
    now += 1;
    expect(session.step().action?.move).toBe('doDraw');
    expect(manual.step().action).toBeNull();
  });

  it('5 秒前保留选择，到期抽牌，主动抽牌后不再重复触发', () => {
    let now = 1000;
    const session = new LocalMatchSession({
      playerCount: 4,
      seed: 'draw-deadline',
      botPlaysCards: false,
      now: () => now,
    });
    runUntilIdle(session);
    expect(session.view().G.turnPhase).toBe('draw');
    expect(session.step().waiting).toBe(true);
    now += 4999;
    expect(session.step().action).toBeNull();
    now += 1;
    expect(session.step().action?.move).toBe('doDraw');
    expect(session.view().G.turnPhase).toBe('action');
    expect(session.step().action).toBeNull();
  });
});
