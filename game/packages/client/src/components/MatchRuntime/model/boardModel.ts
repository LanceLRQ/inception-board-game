// 盘面数据模型：各层的心锁 / 金库 / 梦魇 / 占位者，牌堆，最新动态，焦点层
// 与主题无关：桌面与移动端的牌桌共用同一份数据。
// 只读按座位裁剪后的视图（经 StageState 转换）；梦主能看到的额外信息（未翻开的梦魇、
// 未开金库的内容）取决于视图里是否带了这些字段，这里不做任何权限判断，有什么显示什么。

import type { MatchView } from '@icgame/game-engine';
import type { StageState, StageVault } from './stageState';
import { getCharacterSkillSummary } from '../../../lib/cards';
import type { Activity } from './activity';

/** 盘面从上到下的层号：第 4 层在上，最下是迷失层 */
export const BOARD_LAYERS = [4, 3, 2, 1, 0] as const;

/** 金库内容在界面里用的卡面编号 */
export type VaultFace = 'vault_back' | 'vault_secret' | 'vault_gold';

interface BoardVault {
  readonly id: string;
  readonly opened: boolean;
  readonly contentType: StageVault['contentType'];
  /** 缩略图与详情用的卡面：未开的金库一律是背面 */
  readonly face: VaultFace;
}

interface BoardNightmare {
  readonly revealed: boolean;
  /** 能看到的梦魇牌；看不到（盗梦者面对未翻开的梦魇）为 null */
  readonly cardId: string | null;
}

export interface BoardOccupant {
  readonly id: string;
  readonly name: string;
  readonly isSelf: boolean;
  readonly isCurrent: boolean;
  readonly isMaster: boolean;
  /** 已翻开（或本人 / 梦主）的角色牌；其余为 null，不显示角色名 */
  readonly characterId: string | null;
  readonly characterName: string | null;
}

export interface BoardLayer {
  readonly layer: number;
  /** 这一层对应的原版梦境牌（卡图用作层卡的底图） */
  readonly dreamCardId: string;
  readonly heartLock: number;
  readonly vaults: readonly BoardVault[];
  /** 这一层有梦魇信息可显示才有值 */
  readonly nightmare: BoardNightmare | null;
  readonly occupants: readonly BoardOccupant[];
  /** 本人所在层 */
  readonly hasViewer: boolean;
  /** 有人正在这一层打出【解封】、响应窗口开启中 */
  readonly unlocking: boolean;
}

export interface BoardDeck {
  readonly remaining: number;
  /** 按公开信息推算的牌总数：牌库 + 弃牌堆 + 各人手牌数 + 移出游戏的牌 */
  readonly total: number;
}

/** 牌堆：弃牌堆整堆公开（堆底在前、堆顶在最后），本回合出牌区是当前行动者本回合打出的牌 */
export interface BoardPiles {
  readonly discard: readonly string[];
  readonly played: readonly string[];
}

export interface BoardModel {
  /** 第 4 层 → 迷失层 */
  readonly layers: readonly BoardLayer[];
  readonly focusLayer: number;
  readonly viewerLayer: number;
  readonly deck: BoardDeck;
  readonly piles: BoardPiles;
  /** 最新动态；没有可显示的内容为 null */
  readonly activity: Activity | null;
}

const OPENED_FACE: Record<'secret' | 'coin' | 'empty', VaultFace> = {
  secret: 'vault_secret',
  coin: 'vault_gold',
  empty: 'vault_back',
};

/** 一座金库的展示数据；已开的金库按内容显示卡面，未开的显示背面 */
export function boardVaultOf(vault: StageVault): BoardVault {
  const face =
    vault.isOpened && vault.contentType !== 'hidden'
      ? OPENED_FACE[vault.contentType]
      : 'vault_back';
  return { id: vault.id, opened: vault.isOpened, contentType: vault.contentType, face };
}

/** 某一层的原版梦境牌：迷失层是灰色的 dream_limbo，其余是 dream_<层号> */
export function dreamCardOf(layer: number): string {
  return layer === 0 ? 'dream_limbo' : `dream_${layer}`;
}

type PendingUnlock = { playerID: string; layer: number } | null | undefined;

/** 构造每一层的数据（顺序见 BOARD_LAYERS） */
export function buildBoardLayers(
  state: StageState,
  layersView: MatchView['layers'] | undefined,
  pendingUnlock: PendingUnlock,
): BoardLayer[] {
  const viewer = state.players[state.viewerID];
  return BOARD_LAYERS.map((layer) => {
    const stageLayer = state.layers[layer];
    const raw = layersView?.[layer];
    const ids = stageLayer?.playersInLayer ?? [];
    // 迷失层按玩家当前所在层补齐：被淘汰的玩家也可能不在 playersInLayer 里
    const inLayer =
      layer === 0
        ? Object.values(state.players)
            .filter((p) => p.currentLayer === 0 || !p.isAlive)
            .map((p) => p.id)
        : ids;
    const occupants: BoardOccupant[] = [...new Set(inLayer)].flatMap((id) => {
      const p = state.players[id];
      if (!p) return [];
      const isSelf = id === state.viewerID;
      const characterId = p.characterId || null;
      return [
        {
          id,
          name: p.nickname,
          isSelf,
          isCurrent: id === state.currentPlayerID,
          isMaster: id === state.dreamMasterID,
          characterId,
          characterName: characterId ? (getCharacterSkillSummary(characterId)?.name ?? null) : null,
        },
      ];
    });

    let nightmare: BoardNightmare | null = null;
    if (raw) {
      const cardId = raw.nightmareId ?? null;
      if (raw.nightmareRevealed || cardId) {
        nightmare = { revealed: !!raw.nightmareRevealed, cardId };
      }
    } else if (stageLayer?.nightmareRevealed) {
      nightmare = { revealed: true, cardId: null };
    }

    return {
      layer,
      dreamCardId: dreamCardOf(layer),
      heartLock: stageLayer?.heartLockValue ?? 0,
      vaults: state.vaults.filter((v) => v.layer === layer).map(boardVaultOf),
      nightmare,
      occupants,
      hasViewer: !!viewer && viewer.currentLayer === layer,
      unlocking: !!pendingUnlock && pendingUnlock.layer === layer,
    };
  });
}

/** 牌库进度：剩余与按公开信息推算的总数（总数不小于剩余） */
export function deriveDeck(state: StageState, view: MatchView | undefined): BoardDeck {
  const hands = Object.values(state.players).reduce((sum, p) => sum + p.handCount, 0);
  const total =
    state.deckCount + state.discardPile.length + hands + (view?.removedFromGame?.length ?? 0);
  return { remaining: state.deckCount, total: Math.max(total, state.deckCount) };
}

/** 弃牌堆与本回合出牌区；没有视图时本回合出牌为空 */
export function derivePiles(state: StageState, view: MatchView | undefined): BoardPiles {
  return { discard: state.discardPile, played: view?.playedCardsThisTurn ?? [] };
}

export interface BoardInput {
  readonly state: StageState;
  readonly view: MatchView | undefined;
  readonly focusLayer: number;
  readonly activity: Activity | null;
}

export function buildBoardModel(input: BoardInput): BoardModel {
  const { state, view, focusLayer, activity } = input;
  const pendingUnlock = view?.pendingUnlock ?? state.pendingUnlock;
  const viewer = state.players[state.viewerID];
  return {
    layers: buildBoardLayers(state, view?.layers, pendingUnlock),
    focusLayer,
    viewerLayer: viewer?.currentLayer ?? 1,
    deck: deriveDeck(state, view),
    piles: derivePiles(state, view),
    activity,
  };
}

/** 焦点层的选择：点按标签时记下当时本人所在的层 */
export interface FocusPick {
  readonly layer: number;
  readonly viewerLayer: number;
}

/**
 * 焦点层：缺省为本人所在层；点选后固定在所选层，直到本人换层，之后重新跟随本人。
 */
export function resolveFocusLayer(pick: FocusPick | null, viewerLayer: number): number {
  return pick && pick.viewerLayer === viewerLayer ? pick.layer : viewerLayer;
}
