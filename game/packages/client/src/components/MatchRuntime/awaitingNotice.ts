// 对局正在等某位玩家应答时，推导是否轮到本人（用于等待提示与动态栏）；本人的操作界面见 response/awaitedResponse.ts。
// 点名以视图字段的实际形状为准；对本人不可见的点名（视图里为 null）一律视为不是本人。
// 共鸣只是回合末自动结算的标记，不需要任何人应答，不在此列。
// 金币金库的三选一等的是梦主，梦主的操作界面是 MasterNightmareDecisionDialog（弹窗），
// 所以轮到梦主时标 hasOwnUi，等待提示不再叠一条「暂时无法操作」。

import type { MatchView } from '@icgame/game-engine';
import { gravityCurrentPicker } from './controllerDerive';

export interface AwaitingNotice {
  /** 是否轮到本人应答 */
  mine: boolean;
  /** 公开行动者可点名；射手决定是否用技能时保持具体技能私密。 */
  waitingFor?: { action: 'gravity' | 'shooter'; name: string };
  /** 等的是梦主（土星·律令的应答窗口）：别人看到的提示写明在等梦主 */
  master?: true;
  /** 轮到本人时，操作界面是自己的弹窗（不经应答窗口 / 响应条），等待提示不必再显示 */
  hasOwnUi?: true;
}

interface Awaited {
  /** 点名的座位；对本人不可见时为 null */
  seat: string | null;
  /** 轮到该座位时，是否有独立的弹窗承担操作 */
  hasOwnUi?: true;
  /** 等的是梦主 */
  master?: true;
}

/** 当前正在等待应答的座位；没有待决状态返回 undefined。可以由多人同时应答的待决（黑洞·吞噬）按本人是否在名单里判断 */
function awaitedSeat(view: MatchView, mySeat: string | null): Awaited | undefined {
  // 掷骰闸门：点名还没掷的人各自掷，操作界面是骰子弹层；本人在名单里就是本人，否则点名第一个没掷的
  const dice = view.pendingDiceRoll;
  if (dice) {
    const waiting = dice.rollers.filter((id) => !dice.rolled.includes(id));
    const seat = mySeat !== null && waiting.includes(mySeat) ? mySeat : (waiting[0] ?? null);
    return { seat, hasOwnUi: true };
  }
  // 阻塞类先判断，白羊选择不挡住回合主人，放最后
  if (view.pendingKillHandover) return { seat: view.pendingKillHandover.victimID };
  if (view.pendingShootSkillChoice) return { seat: view.pendingShootSkillChoice.shooterID };
  if (view.pendingNightmareUnlock) return { seat: view.pendingNightmareUnlock.playerID };
  if (view.pendingNightmareParams) return { seat: view.dreamMasterID, master: true };
  if (view.pendingChessTranspose) {
    const seat = view.pendingChessTranspose.chooserID ?? view.dreamMasterID;
    return { seat, hasOwnUi: true, ...(seat === view.dreamMasterID ? { master: true } : {}) };
  }
  if (view.pendingGravity)
    return { seat: gravityCurrentPicker(view.pendingGravity), hasOwnUi: true };
  if (view.pendingShootResponse) return { seat: view.pendingShootResponse.targetPlayerID };
  if (view.pendingLibra) {
    // 目标先分牌，分牌后由发动者选一份
    return {
      seat: view.pendingLibra.split
        ? view.pendingLibra.bonderPlayerID
        : view.pendingLibra.targetPlayerID,
    };
  }
  if (view.pendingSudgerRolls) return { seat: view.currentPlayerID };
  if (view.pendingVirgoChoice) return { seat: view.pendingVirgoChoice.virgoID };
  // 黑洞·吞噬：名单里的人各自交牌；本人在名单里就是本人，否则点名名单里的第一个人
  if (view.pendingBlackHoleLevy) {
    const { waiting } = view.pendingBlackHoleLevy;
    return { seat: mySeat !== null && waiting.includes(mySeat) ? mySeat : (waiting[0] ?? null) };
  }
  // 雅典娜是谁只有她本人看得到（视图里为 null）
  if (view.pendingAthenaWit) return { seat: view.pendingAthenaWit.athenaID };
  if (view.pendingDarwinReturn) return { seat: view.pendingDarwinReturn.playerID };
  if (view.pendingSaturnDecree) {
    const seat = view.pendingSaturnDecree.masterID;
    return { seat, ...(seat === view.dreamMasterID ? { master: true } : {}) };
  }
  // 金币金库三选一、梦境窥视是否派贿赂：都等梦主，梦主各有自己的弹窗
  if (view.pendingVaultDecision) return { seat: view.dreamMasterID, hasOwnUi: true };
  if (view.pendingPeekDecision) return { seat: view.dreamMasterID, hasOwnUi: true };
  if (view.pendingAriesChoice) return { seat: view.pendingAriesChoice.ariesID };
  return undefined;
}

export function awaitingNotice(view: MatchView, seat: string | null): AwaitingNotice | null {
  const awaited = awaitedSeat(view, seat);
  if (awaited === undefined) return null;
  const mine = seat !== null && awaited.seat !== null && awaited.seat === seat;
  if (!mine && awaited.seat !== null && (view.pendingGravity || view.pendingShootSkillChoice)) {
    return {
      mine,
      waitingFor: {
        action: view.pendingGravity ? 'gravity' : 'shooter',
        name: view.players[awaited.seat]!.nickname,
      },
    };
  }
  const masterFlag = awaited.master ? ({ master: true } as const) : {};
  return mine && awaited.hasOwnUi ? { mine, hasOwnUi: true } : { mine, ...masterFlag };
}

/**
 * 正在等其应答的座位（座位高亮用）：黑洞·吞噬列出名单里的全部座位，掷骰闸门列出还没掷的全部座位；
 * 对本人不可见的点名不列
 */
export function awaitedSeatIDs(view: MatchView, mySeat: string | null): string[] {
  const dice = view.pendingDiceRoll;
  if (dice) return dice.rollers.filter((id) => !dice.rolled.includes(id));
  const awaited = awaitedSeat(view, mySeat);
  if (!awaited || awaited.seat === null) return [];
  const levy = view.pendingBlackHoleLevy;
  if (levy && levy.waiting.includes(awaited.seat)) return [...levy.waiting];
  return [awaited.seat];
}
