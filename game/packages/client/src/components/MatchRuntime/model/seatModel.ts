// 桌面玩家列表与移动端同桌面板共用的角色、座位状态和角标。
// 顺序沿用 computeRailSlots；座位只看不选，所有数据都来自按座位裁剪后的视图。

import type { MatchView } from '@icgame/game-engine';
import { getCardName, getCharacterSkillSummary } from '../../../lib/cards';
import type { SeatMarker } from '../seatMarkers';
import type { StageState } from './stageState';
import { computeRailSlots } from './turnOrder';

interface SeatView {
  readonly id: string;
  readonly nickname: string;
  readonly isViewer: boolean;
  readonly isMaster: boolean;
  readonly isCurrent: boolean;
  /** 对局正在等这个座位应答 */
  readonly isAwaited: boolean;
  /** 已迷失（所在层 0 或已阵亡） */
  readonly isLost: boolean;
  readonly layer: number;
  readonly handCount: number;
  /** 角色牌（开局全员翻开）；视图里还没有角色时为 null */
  readonly characterId: string | null;
  /** 已翻开（梦主与本人不算「翻露」标记，由调用方按 isMaster / isViewer 判断） */
  readonly isRevealed: boolean;
  readonly markers: readonly SeatMarker[];
}

/** 全部座位，顺序为行动轴顺序（梦主在首位，本人也在其中） */
export function buildSeatViews(
  state: StageState,
  markersBySeat: Readonly<Record<string, readonly SeatMarker[]>> | undefined,
  awaitedSeats: readonly string[] = [],
): SeatView[] {
  const slots = computeRailSlots({
    playerOrder: state.playerOrder,
    players: state.players,
    viewerID: state.viewerID,
    masterID: state.dreamMasterID,
    currentPlayerID: state.currentPlayerID,
  });
  return slots.flatMap((slot) => {
    const p = state.players[slot.id];
    if (!p) return [];
    // 角色牌开局全员翻开，视图里给什么就显示什么（阵营另由视图裁剪，这里不读）
    return [
      {
        id: slot.id,
        nickname: p.nickname,
        isViewer: slot.isViewer,
        isMaster: slot.isMaster,
        isCurrent: slot.isCurrent,
        isAwaited: awaitedSeats.includes(slot.id),
        isLost: p.currentLayer === 0 || !p.isAlive,
        layer: p.currentLayer,
        handCount: p.handCount,
        characterId: p.characterId || null,
        isRevealed: p.isRevealed,
        markers: markersBySeat?.[slot.id] ?? [],
      },
    ];
  });
}

/** 梦主座位旁的世界观：视图里有什么显示什么（只给卡名），没有为空数组 */
export function worldViewNames(view: Pick<MatchView, 'activeWorldViews'> | undefined): string[] {
  return (view?.activeWorldViews ?? []).map((id) => getCardName(id));
}

/** 正式对局按梦主座位当前持有的角色牌判定世界观，角色未分配时没有世界观。 */
export function currentWorldView(state: StageState) {
  const id = state.players[state.dreamMasterID]?.characterId;
  const world = id && getCharacterSkillSummary(id)?.worldView;
  return world ? { id, ...world } : null;
}
