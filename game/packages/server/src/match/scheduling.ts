// 对局房间的排程判定（纯函数）
//
// 只回答「上一步之后接下来该做什么、等多久」，不持有状态也不碰计时器。

import type { SetupState } from '@icgame/game-engine/setup';
import type { MatchState } from '@icgame/game-engine/runner';
import {
  DICE_ROLL_TIMEOUT_MS,
  getDrawTimeoutMs,
  RESPONSE_WINDOW_TIMEOUT_MS,
  listAwaiting,
} from '@icgame/game-engine';
import { nextAutoAction, type AutoAction } from '@icgame/bot';

export interface TimingConfig {
  /** 自动行动的短延迟 */
  botStepDelayMs: number;
  /** 有待结算事项（非响应窗口）时的截止时长 */
  pendingTimeoutMs: number;
  /** 回合主人正常行动的截止时长 */
  turnTimeoutMs: number;
  /** 响应窗口截止时长的上限，取它与窗口自带时长中较小的；不给就不设上限（测试用，缩短等待） */
  responseTimeoutCapMs?: number;
}

export const DEFAULT_TIMING: TimingConfig = {
  botStepDelayMs: 800,
  pendingTimeoutMs: 45_000,
  turnTimeoutMs: 120_000,
};

export type NextSchedule =
  | { kind: 'auto'; action: AutoAction; delayMs: number }
  | { kind: 'deadline'; delayMs: number }
  /** 对局已结束 */
  | { kind: 'none' };

/** 是否存在会挡住其他行动的待结算事项（响应窗口另算）；不挡人的待选择不改变回合主人的时限 */
function hasBlockingPending(G: SetupState): boolean {
  return listAwaiting(G).some((item) => item.blocking && item.field !== 'pendingResponseWindow');
}

export function responseWindowDuration(timeoutMs: number, timing: TimingConfig): number {
  return Math.min(timeoutMs, timing.responseTimeoutCapMs ?? Infinity);
}

/**
 * 截止时长：响应窗口用窗口自己的，土星·律令的应答窗口用与解封响应窗口同一档（受同一个上限约束；
 * 土星局里每张牌都要等一次，不能用 45 秒的待结算时限）；掷骰闸门单独一档，从闸门打开起算、
 * 被点名的人共用（diceElapsedMs 是闸门已经开了多久）；其次待结算事项，否则回合主人的正常行动
 */
function deadlineMs(
  state: MatchState<SetupState>,
  timing: TimingConfig,
  diceElapsedMs: number,
  responseElapsedMs: number,
): number {
  if (state.G.pendingSaturnDecree) {
    return responseWindowDuration(RESPONSE_WINDOW_TIMEOUT_MS, timing);
  }
  const window = state.G.pendingResponseWindow;
  if (window)
    return Math.max(0, responseWindowDuration(window.timeoutMs, timing) - responseElapsedMs);
  if (state.G.pendingDiceRoll) {
    const limit = Math.min(DICE_ROLL_TIMEOUT_MS, timing.responseTimeoutCapMs ?? Infinity);
    return Math.max(0, limit - diceElapsedMs);
  }
  if (hasBlockingPending(state.G)) return timing.pendingTimeoutMs;
  if (state.G.turnPhase === 'draw') return getDrawTimeoutMs(state.G);
  return timing.turnTimeoutMs;
}

/**
 * policySeats：按 Bot 策略在出牌阶段打行动牌的座位，只应是真正的 Bot 座位。
 * 托管中的真人座位不列入（它们只是代为推进，不替真人出牌）；缺省不列任何座位。
 * diceElapsedMs / responseElapsedMs：当前掷骰闸门 / 响应窗口已开启的毫秒数。
 */
export function planNext(
  state: MatchState<SetupState>,
  humanSeats: readonly string[],
  timing: TimingConfig,
  policySeats: readonly string[] = [],
  diceElapsedMs = 0,
  responseElapsedMs = 0,
): NextSchedule {
  if (state.ctx.gameover !== undefined) return { kind: 'none' };
  const responseRemaining =
    state.G.pendingResponseWindow && !state.G.pendingSaturnDecree
      ? deadlineMs(state, timing, diceElapsedMs, responseElapsedMs)
      : null;
  if (responseRemaining === 0) return { kind: 'deadline', delayMs: 0 };
  const action = nextAutoAction(state, {
    humanPlayerIDs: humanSeats,
    policySeatIDs: policySeats,
  });
  if (action !== null)
    return {
      kind: 'auto',
      action,
      delayMs: Math.min(timing.botStepDelayMs, responseRemaining ?? Infinity),
    };
  return {
    kind: 'deadline',
    delayMs: responseRemaining ?? deadlineMs(state, timing, diceElapsedMs, responseElapsedMs),
  };
}

/** 截止时间到了：以所有座位都自动为前提取一步，只推进流程、不替任何座位打行动牌；取不到返回 null */
export function timeoutAction(state: MatchState<SetupState>): AutoAction | null {
  return nextAutoAction(state, { humanPlayerIDs: [] });
}
