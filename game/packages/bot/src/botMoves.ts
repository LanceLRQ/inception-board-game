// 本地人机对局 Bot 的选 move 与参数构造（面向对局状态的纯函数）
// 策略：尽量推进流程，不主动使用复杂 move（避免参数构造错误）；
//       有待结算事项时优先结算。

import type { SetupState } from '@icgame/game-engine/setup';
import { viewFor } from '@icgame/game-engine';
import { cardValues } from './actionPolicy.js';
import { MOVE_PRIORITY } from './moveTables.js';

/** 仅在存在对应待结算状态时才合法的 move；无待结算时调用会被引擎判为非法，必须从候选中排除 */
const PENDING_ONLY_MOVES: ReadonlySet<string> = new Set([
  'resolveGraft',
  'resolveGravityPick',
  'resolveLibraSplit',
  'resolveLibraPick',
  'resolveSudgerPick',
  'resolveShootMove',
]);

/** 为 Bot 从合法名单里选一个 move 名（需要对局状态做上下文决策） */
export function pickBotMove(G: SetupState, botID: string, legal: readonly string[]): string | null {
  if (legal.length === 0) return null;

  const view = viewFor(G, botID, { gameOver: false });
  // 嫁接待结算必须优先
  if (view.pendingGraft?.playerID === botID && legal.includes('resolveGraft')) {
    return 'resolveGraft';
  }
  // docs/manual/04-action-cards.md 万有引力：每个座位亲自挑牌
  const pg = view.pendingGravity;
  if (
    pg &&
    pg.pickOrder[pg.pickCursor % pg.pickOrder.length] === botID &&
    legal.includes('resolveGravityPick')
  ) {
    return 'resolveGravityPick';
  }
  // 定罪双骰待选：由 shooter（= 当前回合玩家）驱动 A/B 选择
  // 对照：game-engine/src/game.ts resolveSudgerPick 守卫（非当前回合玩家 → 非法）
  if (
    view.pendingSudgerRolls &&
    view.currentPlayerID === botID &&
    legal.includes('resolveSudgerPick')
  ) {
    return 'resolveSudgerPick';
  }

  // SHOOT 判定为移动、待选层：仅发动方可消费；Bot 是发动方则立即结算
  // 对照：game-engine/src/game.ts resolveShootMove 守卫
  const psm = view.pendingShootMove;
  if (psm && psm.shooterID === botID && legal.includes('resolveShootMove')) {
    return 'resolveShootMove';
  }

  // 弃牌阶段：手牌超限必须走 doDiscard；否则 skipDiscard（巨蟹·庇佑之下没有上限，不必弃）
  // 对照：game-engine skipDiscard 守卫（必须弃的张数 > 0 → 非法）
  if (legal.includes('doDiscard') || legal.includes('skipDiscard')) {
    const mustDiscard = (view.discardRequired ?? 0) > 0;
    if (mustDiscard && legal.includes('doDiscard')) return 'doDiscard';
    if (!mustDiscard && legal.includes('skipDiscard')) return 'skipDiscard';
  }

  // 排除仅待结算态可用的 move（有待结算的情况上面已处理）
  const candidates = legal.filter((m) => !PENDING_ONLY_MOVES.has(m));
  const sorted = [...candidates].sort(
    (a, b) => (MOVE_PRIORITY[a] ?? 99) - (MOVE_PRIORITY[b] ?? 99),
  );
  return sorted[0] ?? null;
}

/** 为特定 move 构造默认参数（L0 Bot：最简参数） */
export function defaultArgsFor(move: string, G: SetupState, botID: string): unknown[] {
  const view = viewFor(G, botID, { gameOver: false });
  const hand = view.players[botID]?.hand ?? [];
  switch (move) {
    case 'doDiscard': {
      // 手牌超限则弃掉前 N 张（N = 必须弃的张数）；没超限或被庇佑时返回 [[]]
      return [hand.slice(0, view.discardRequired ?? 0)];
    }
    case 'resolveGraft': {
      // 简单策略：取手牌前 2 张放回牌库顶
      return [hand.slice(0, 2)];
    }
    case 'respondBlackHoleLevy': {
      // 代交牌：交出手牌里的第 1 张
      return [hand[0]];
    }
    case 'respondDarwinReturn': {
      // 与嫁接一致：取手牌前 2 张放回牌库顶
      return [hand.slice(0, 2)];
    }
    case 'resolveGravityPick': {
      const pool = view.pendingGravity?.pool ?? [];
      const values = cardValues([...hand, ...pool]).slice(hand.length);
      return [pool[values.indexOf(Math.max(...values))]];
    }
    case 'resolveSudgerPick': {
      // 简单策略：选较大的点数（更可能命中 SHOOT 结算）
      // 对照：game-engine/src/game.ts resolveSudgerPick —— pick: 'A' | 'B'
      const psr = view.pendingSudgerRolls;
      if (!psr) return ['A'];
      return [psr.rollA >= psr.rollB ? 'A' : 'B'];
    }
    case 'resolveShootMove': {
      // 简单策略：选 choices 的第一个（可行即可，L0 不做博弈优化）
      // 对照：game-engine/src/game.ts resolveShootMove
      const choices = view.pendingShootMove?.choices ?? [];
      return [choices[0] ?? 1];
    }
    case 'resolveLibraSplit': {
      // Bot 代被要求分牌的玩家：把其手牌按下标奇偶分两堆（偶数下标放第一堆，奇数下标放第二堆）
      const targetID = view.pendingLibra?.targetPlayerID;
      const targetHand = targetID === botID ? hand : [];
      const pile1: string[] = [];
      const pile2: string[] = [];
      targetHand.forEach((c, i) => (i % 2 === 0 ? pile1 : pile2).push(c));
      return [pile1, pile2];
    }
    case 'resolveLibraPick': {
      // Bot 代 bonder：比较两堆，选大的一堆；等长选 pile1
      const split = view.pendingLibra?.split;
      if (!split) return ['pile1'];
      return [split.pile1Count >= split.pile2Count ? 'pile1' : 'pile2'];
    }
    default:
      return [];
  }
}
