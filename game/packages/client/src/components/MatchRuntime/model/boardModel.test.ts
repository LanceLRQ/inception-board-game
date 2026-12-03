import { describe, it, expect } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import { adaptViewToStage } from './viewAdapter';
import {
  BOARD_LAYERS,
  boardVaultOf,
  buildBoardLayers,
  buildBoardModel,
  deriveDeck,
  derivePiles,
  dreamCardOf,
  resolveFocusLayer,
} from './boardModel';

function stageOf(id: 'thief' | 'master') {
  const sc = buildFixtureScenario(id);
  const G = sc.view.G as MatchView;
  const state = adaptViewToStage({ G, ctx: sc.view.ctx, humanPlayerID: sc.seat })!;
  return { sc, G, state };
}

describe('buildBoardLayers', () => {
  it('从第 4 层到迷失层共 5 行，顺序固定', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    expect(rows.map((r) => r.layer)).toEqual([...BOARD_LAYERS]);
    expect(BOARD_LAYERS).toEqual([4, 3, 2, 1, 0]);
  });

  it('心锁值来自视图，本人所在层标 hasViewer', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    const viewerLayer = state.players[state.viewerID]!.currentLayer;
    expect(rows.filter((r) => r.hasViewer).map((r) => r.layer)).toEqual([viewerLayer]);
    for (const r of rows) {
      expect(r.heartLock).toBe(state.layers[r.layer]?.heartLockValue ?? 0);
    }
  });

  it('每个玩家只出现在自己所在的层，标出本人', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    const all = rows.flatMap((r) => r.occupants);
    const ids = all.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(all.find((o) => o.isSelf)?.id).toBe(state.viewerID);
  });

  it('只将梦主座位的占位者标为梦主', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    const occupants = rows.flatMap((r) => r.occupants);
    expect(occupants.filter((o) => o.isMaster).map((o) => o.id)).toEqual([G.dreamMasterID]);
    expect(occupants.find((o) => o.isSelf)?.isMaster).toBe(false);
  });

  it('盗梦者看不到未翻开的梦魇，梦主能看到', () => {
    const t = stageOf('thief');
    const m = stageOf('master');
    const thiefRows = buildBoardLayers(t.state, t.G.layers, null);
    expect(thiefRows.every((r) => r.nightmare === null || r.nightmare.revealed)).toBe(true);
    const masterRows = buildBoardLayers(m.state, m.G.layers, null);
    const hidden = masterRows.filter((r) => r.nightmare && !r.nightmare.revealed);
    for (const r of hidden) expect(r.nightmare!.cardId).not.toBeNull();
  });

  it('刷新后的盘面按层显示本座位的历史快照，易位后仍记在原层，开库以实际内容为准', () => {
    const { sc, G } = stageOf('thief');
    const remembered = { ...G, knownVaults: { 1: 'secret' as const } };
    const first = remembered.vaults.find((v) => v.layer === 1)!;
    const second = remembered.vaults.find((v) => v.layer === 2)!;
    const swapped: MatchView = {
      ...remembered,
      vaults: [
        { ...first, layer: 2, contentType: null },
        { ...second, layer: 1, contentType: null },
      ],
    };
    const board = (view: MatchView) => {
      const state = adaptViewToStage({ G: view, ctx: sc.view.ctx, humanPlayerID: sc.seat })!;
      return buildBoardLayers(state, view.layers, null).flatMap((row) => row.vaults);
    };
    expect(board(swapped)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, contentType: 'hidden' }),
        expect.objectContaining({ id: second.id, contentType: 'secret', opened: false }),
      ]),
    );
    const opened: MatchView = {
      ...swapped,
      vaults: [{ ...second, layer: 1, isOpened: true, contentType: 'coin' as const }],
    };
    expect(board(opened)[0]).toMatchObject({
      contentType: 'coin',
      opened: true,
      face: 'vault_gold',
    });
    expect(board({ ...swapped, knownVaults: {} }).every((v) => v.contentType === 'hidden')).toBe(
      true,
    );
  });

  it('金库行：未开的金库显示背面', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    for (const r of rows) {
      for (const v of r.vaults) {
        if (!v.opened) expect(v.face).toBe('vault_back');
      }
    }
  });
});

describe('dreamCardOf', () => {
  it('每一层取对应的原版梦境牌，迷失层是灰色那张', () => {
    expect(dreamCardOf(0)).toBe('dream_limbo');
    expect([1, 2, 3, 4].map(dreamCardOf)).toEqual(['dream_1', 'dream_2', 'dream_3', 'dream_4']);
  });

  it('每一行带着自己的梦境牌', () => {
    const { state, G } = stageOf('thief');
    const rows = buildBoardLayers(state, G.layers, G.pendingUnlock);
    for (const r of rows) expect(r.dreamCardId).toBe(dreamCardOf(r.layer));
  });
});

describe('derivePiles', () => {
  it('弃牌堆整堆公开、堆顶在最后；本回合出牌照视图给出', () => {
    const { state, G } = stageOf('thief');
    const piles = derivePiles(
      { ...state, discardPile: ['action_kick', 'action_shoot'] },
      { ...G, playedCardsThisTurn: ['action_unlock'] },
    );
    expect(piles.discard).toEqual(['action_kick', 'action_shoot']);
    expect(piles.played).toEqual(['action_unlock']);
  });

  it('没有视图时本回合出牌为空', () => {
    const { state } = stageOf('thief');
    expect(derivePiles(state, undefined).played).toEqual([]);
  });
});

describe('boardVaultOf', () => {
  const base = { id: 'v', layer: 1 };
  it('已开的金库按内容选卡面', () => {
    expect(boardVaultOf({ ...base, isOpened: true, contentType: 'secret' }).face).toBe(
      'vault_secret',
    );
    expect(boardVaultOf({ ...base, isOpened: true, contentType: 'coin' }).face).toBe('vault_gold');
    expect(boardVaultOf({ ...base, isOpened: true, contentType: 'empty' }).face).toBe('vault_back');
  });

  it('未开或内容未知时是背面', () => {
    expect(boardVaultOf({ ...base, isOpened: false, contentType: 'secret' }).face).toBe(
      'vault_back',
    );
    expect(boardVaultOf({ ...base, isOpened: true, contentType: 'hidden' }).face).toBe(
      'vault_back',
    );
  });
});

describe('resolveFocusLayer', () => {
  it('没有点选时跟随本人所在层', () => {
    expect(resolveFocusLayer(null, 2)).toBe(2);
  });

  it('点选后固定在所选层', () => {
    expect(resolveFocusLayer({ layer: 4, viewerLayer: 2 }, 2)).toBe(4);
  });

  it('本人换层后重新跟随', () => {
    expect(resolveFocusLayer({ layer: 4, viewerLayer: 2 }, 3)).toBe(3);
  });
});

describe('buildBoardLayers · 解封与占位者', () => {
  it('解封发生的层标 unlocking，其余层不标', () => {
    const { state, G } = stageOf('thief');
    const layers = buildBoardLayers(state, G.layers, { playerID: '3', layer: 2 });
    expect(layers.filter((l) => l.unlocking).map((l) => l.layer)).toEqual([2]);
  });

  it('占位者的角色照视图给出（角色牌开局全员翻开）', () => {
    const { state, G } = stageOf('thief');
    const occupants = buildBoardLayers(state, G.layers, null).flatMap((l) => l.occupants);
    for (const o of occupants) {
      const p = state.players[o.id]!;
      expect(o.characterId).toBe(p.characterId || null);
      expect(o.characterName !== null).toBe(o.characterId !== null && !!o.characterName);
    }
  });
});

describe('deriveDeck', () => {
  it('总数不小于剩余，且包含弃牌堆与各人手牌', () => {
    const { state, G } = stageOf('thief');
    const deck = deriveDeck(state, G);
    const hands = Object.values(state.players).reduce((n, p) => n + p.handCount, 0);
    expect(deck.remaining).toBe(state.deckCount);
    expect(deck.total).toBe(
      state.deckCount + state.discardPile.length + hands + G.removedFromGame.length,
    );
    expect(deck.total).toBeGreaterThanOrEqual(deck.remaining);
  });
});

describe('buildBoardModel', () => {
  it('汇总各层、焦点层与最新动态', () => {
    const { state, G } = stageOf('thief');
    const board = buildBoardModel({
      state,
      view: G,
      focusLayer: 2,
      activity: null,
    });
    expect(board.layers.map((l) => l.layer)).toEqual([...BOARD_LAYERS]);
    expect(board.focusLayer).toBe(2);
    expect(board.viewerLayer).toBe(state.players[state.viewerID]!.currentLayer);
    expect(board.activity).toBeNull();
  });

  it('没有视图时仍能由状态构造', () => {
    const { state } = stageOf('thief');
    const board = buildBoardModel({
      state,
      view: undefined,
      focusLayer: 1,
      activity: null,
    });
    expect(board.deck.remaining).toBe(state.deckCount);
    expect(board.piles.discard).toEqual(state.discardPile);
  });
});
