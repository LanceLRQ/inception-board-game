// 将对局视图 G 与流程信息 ctx 适配为 StageState 结构，供对局界面的盘面与座位模型（桌面舞台、移动布局的行动轴与层塔）使用
//
// 注意：这是纯展示层适配，不影响 MatchRuntime 的真实交互（pendingPlay / Dialog 群等）

import type { MatchView, RunnerCtx, SeatInfo } from '@icgame/game-engine';
import type { CardID } from '@icgame/shared';
import { avatarSeedOf } from '../../../lib/avatarSeed';
import type { StageState, StagePlayer, StageLayer, StageVault } from './stageState.js';

export interface AdaptViewToStageOpts {
  G: MatchView;
  ctx: Pick<RunnerCtx, 'currentPlayer'>;
  /** 本人的座位号 */
  humanPlayerID: string;
  /** 房间 ID */
  matchId?: string;
  /** 座位表：头像种子从这里取（公开信息）；不给时按座位与昵称推导 */
  seats?: readonly SeatInfo[];
}

/**
 * 把对局视图 G 与流程信息 ctx 转成 StageState 视图。
 * 入参已经是按座位裁剪过的视图：他人手牌为 null、只有张数，牌库只有张数。这里只做结构对齐。
 */
export function adaptViewToStage(opts: AdaptViewToStageOpts): StageState | null {
  const { G, ctx, humanPlayerID, matchId = 'local-match', seats } = opts;
  const seatInfoById = new Map((seats ?? []).map((s) => [s.seat, s]));
  const rawPlayers = G.players;
  if (!rawPlayers) return null;

  const dreamMasterID = G.dreamMasterID ?? '';
  const playerOrder = G.playerOrder ?? Object.keys(rawPlayers).sort();
  const currentPlayerID = ctx.currentPlayer ?? playerOrder[0] ?? '';

  const players: Record<string, StagePlayer> = {};
  for (const id of playerOrder) {
    const p = rawPlayers[id]!;
    players[id] = {
      id,
      nickname: p.nickname ?? id,
      avatarSeed: avatarSeedOf(
        seatInfoById.get(id) ?? { seat: id, nickname: p.nickname ?? id },
        id,
      ),
      faction: p.faction === 'master' ? 'master' : 'thief',
      characterId: p.characterId ?? '',
      isRevealed: !!p.isRevealed,
      currentLayer: p.currentLayer ?? 1,
      // 视图里只有本人（和对局结束后）带牌；其他玩家 hand 为 null，只看张数
      hand: id === humanPlayerID && Array.isArray(p.hand) ? p.hand : null,
      handCount: p.handCount ?? 0,
      isAlive: p.isAlive === undefined ? true : !!p.isAlive,
    };
  }

  const layers: Record<number, StageLayer> = {};
  for (const [k, info] of Object.entries(G.layers ?? {})) {
    const layerNum = info.layer ?? Number(k);
    layers[layerNum] = {
      layer: layerNum,
      heartLockValue: info.heartLockValue ?? 0,
      playersInLayer: info.playersInLayer ?? [],
      nightmareRevealed: !!info.nightmareRevealed,
    };
  }

  const vaults: StageVault[] = (G.vaults ?? []).map((v, i) => ({
    id: v.id ?? `vault_${i}`,
    layer: v.layer ?? 0,
    // 公开或正在查看的实际牌面优先；否则只展示本座位上次窥视该层时的快照。
    contentType: v.contentType ?? G.knownVaults?.[v.layer] ?? 'hidden',
    isOpened: !!v.isOpened,
  }));

  // 视图里牌库只有张数，没有牌序
  const deckCount = G.deck?.cardCount ?? 0;
  const discardPile: CardID[] = G.deck?.discardPile ?? [];

  return {
    matchId,
    viewerID: humanPlayerID,
    phase: 'playing',
    turnPhase: G.turnPhase ?? 'action',
    turnNumber: G.turnNumber ?? 0,
    currentPlayerID,
    dreamMasterID,
    players,
    playerOrder,
    layers,
    vaults,
    deckCount,
    discardPile,
    pendingUnlock: G.pendingUnlock ?? null,
  };
}
