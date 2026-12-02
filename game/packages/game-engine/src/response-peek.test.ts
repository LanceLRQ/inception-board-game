// 梦境窥视三段式回归测试
// 对照：docs/manual/04-action-cards.md 梦境窥视 效果①
//
// 规则原文（效果①盗梦者）：
//   "仅盗梦者使用，梦主可以先给予你 1 张贿赂牌。你查看任意一层梦境的金库，
//    且不得公布你看到的结果。"
//   解析："盗梦者使用【梦境窥视】的效果①时，梦主先决定是否让该盗梦者抽取
//    1 张贿赂牌，然后该盗梦者再查看任意一层梦境的金库。当梦主的贿赂牌已经派完时，
//    你使用【梦境窥视】是不会收到贿赂牌的。"
//
// 三段式流程：
//   1. playPeek(cardId, targetLayer) — 盗梦者打出
//      - 若 bribePool 有 inPool 贿赂：挂起 pendingPeekDecision，等梦主决策
//      - 若已派完：跳过决策，直接挂起 peekReveal（无负担窥视）
//   2. masterPeekBribeDecision(deal: boolean) — 梦主决策（不 guard turnPhase，回合外可调）
//      - deal=true：随机派 1 张贿赂给 peekerID（可能命中 DEAL → 转阵营）
//      - deal=false：跳过派发
//      - 两分支都清 pendingPeekDecision 并挂起 peekReveal
//   3. peekerAcknowledge() — 盗梦者确认查看完毕 → 清 peekReveal + 记录 moveCounter
//
// 看牌者能看到哪些金库的视图授权，见 engine/matchView.test.ts 与 engine/matchView.leak.test.ts。

import { describe, it, expect } from 'vitest';
import type { CardID, Layer } from '@icgame/shared';
import { createTestState, callMove, makePlayer, withBribes } from './testing/fixtures.js';
import type { SetupState } from './setup.js';

const PEEK_CARD: CardID = 'action_dream_peek' as CardID;

/**
 * 默认场景：
 *   - p1 盗梦者 layer 1 · 手牌 [PEEK_CARD]（窥视发起者）
 *   - p2 盗梦者 layer 2 · 空手
 *   - p3 盗梦者 layer 3 · 空手
 *   - pM 梦主 layer 4 · 空手
 *   - 4 个金库（L1 秘密 / L2-L4 金币，标识 v-1 ~ v-4 按层号）
 *   - 默认不给 bribePool（各测试按需塞 withBribes）
 */
function sceneBeforePeek(): SetupState {
  const base = createTestState({
    phase: 'playing',
    turnPhase: 'action',
    turnNumber: 1,
    currentPlayerID: 'p1',
    dreamMasterID: 'pM',
  });
  return {
    ...base,
    players: {
      ...base.players,
      p1: makePlayer({
        id: 'p1',
        nickname: 'P1',
        faction: 'thief',
        currentLayer: 1 as Layer,
        hand: [PEEK_CARD],
      }),
      p2: makePlayer({
        id: 'p2',
        nickname: 'P2',
        faction: 'thief',
        currentLayer: 2 as Layer,
      }),
      p3: makePlayer({
        id: 'p3',
        nickname: 'P3',
        faction: 'thief',
        currentLayer: 3 as Layer,
      }),
      p4: makePlayer({
        id: 'p4',
        nickname: 'P4',
        faction: 'thief',
        currentLayer: 1 as Layer,
      }),
      pM: makePlayer({
        id: 'pM',
        nickname: 'M',
        faction: 'master',
        currentLayer: 4 as Layer,
      }),
    },
    layers: {
      ...base.layers,
      1: { ...base.layers[1]!, playersInLayer: ['p1', 'p4'] },
      2: { ...base.layers[2]!, playersInLayer: ['p2'] },
      3: { ...base.layers[3]!, playersInLayer: ['p3'] },
      4: { ...base.layers[4]!, playersInLayer: ['pM'] },
    },
  };
}

/** 给 bribePool 塞 N 张 inPool 贿赂（默认 1 fail + 1 deal） */
function withStandardBribes(state: SetupState): SetupState {
  return withBribes(state, [
    { id: 'bribe-fail-1', kind: 'fail', status: 'inPool', heldBy: null, originalOwnerId: null },
    { id: 'bribe-deal-1', kind: 'deal', status: 'inPool', heldBy: null, originalOwnerId: null },
  ]);
}

describe('OOT-02 · 梦境窥视三段式（F5~F8 red test）', () => {
  describe('A · playPeek 校验与状态转移', () => {
    it('非盗梦者（梦主）出 playPeek → INVALID_MOVE', () => {
      let s = sceneBeforePeek();
      s = { ...s, players: { ...s.players, pM: { ...s.players.pM!, hand: [PEEK_CARD] } } };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('死亡盗梦者出 playPeek → INVALID_MOVE', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        players: {
          ...s0.players,
          p1: { ...s0.players.p1!, isAlive: false, deathTurn: 1 },
        },
      };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('手中无 action_dream_peek → INVALID_MOVE', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        players: { ...s0.players, p1: { ...s0.players.p1!, hand: [] } },
      };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('targetLayer 越界（0 / 5）→ INVALID_MOVE', () => {
      const s = sceneBeforePeek();
      expect(callMove(s, 'playPeek', [PEEK_CARD, 0], { currentPlayer: 'p1' })).toBe('INVALID_MOVE');
      expect(callMove(s, 'playPeek', [PEEK_CARD, 5], { currentPlayer: 'p1' })).toBe('INVALID_MOVE');
    });

    it('该层无金库 → INVALID_MOVE（理论上 1-4 层都应有金库，此测验守卫）', () => {
      const s0 = sceneBeforePeek();
      // 清空 layer 2 的金库
      const s = { ...s0, vaults: s0.vaults.filter((v) => v.layer !== 2) };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('已有 pendingPeekDecision 时再调 playPeek → INVALID_MOVE', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' });
      expect(s1).not.toBe('INVALID_MOVE');
      // 给 p1 再补一张 peek，再试
      const s = {
        ...(s1 as SetupState),
        players: {
          ...(s1 as SetupState).players,
          p1: { ...(s1 as SetupState).players.p1!, hand: [PEEK_CARD] },
        },
      };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('已有 peekReveal 时再调 playPeek → INVALID_MOVE', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        peekReveal: { peekerID: 'p1', revealKind: 'vault' as const, vaultLayer: 2 },
      };
      const r = callMove(s, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('贿赂池有 inPool → 成功挂起 pendingPeekDecision 且不立即挂 peekReveal', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const r = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.pendingPeekDecision).toEqual({ peekerID: 'p1', targetLayer: 3 });
      expect(s.peekReveal).toBeNull();
      expect(s.peekedVaultsByPlayer).toEqual({});
      // action_dream_peek 进弃牌堆
      expect(s.deck.discardPile).toContain(PEEK_CARD);
      // 玩家 p1 手牌少 1 张
      expect(s.players.p1!.hand).toEqual([]);
    });

    it('贿赂池 inPool=0 → 跳过梦主决策，直接挂 peekReveal（无负担窥视）', () => {
      const s0 = sceneBeforePeek();
      // 池里只有 dealt 的，没有 inPool
      const s1 = withBribes(s0, [
        { id: 'bribe-fail-1', kind: 'fail', status: 'dealt', heldBy: 'p2', originalOwnerId: 'p2' },
      ]);
      const r = callMove(s1, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.pendingPeekDecision).toBeNull();
      expect(s.peekReveal).toEqual({ peekerID: 'p1', revealKind: 'vault', vaultLayer: 2 });
      expect(s.peekedVaultsByPlayer).toEqual({ p1: { 2: 'coin' } });
    });

    it('贿赂池完全为空 → 同样直接挂 peekReveal', () => {
      const s0 = sceneBeforePeek(); // bribePool: []
      const r = callMove(s0, 'playPeek', [PEEK_CARD, 4], { currentPlayer: 'p1' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.peekReveal).toEqual({ peekerID: 'p1', revealKind: 'vault', vaultLayer: 4 });
      expect(s.pendingPeekDecision).toBeNull();
    });
  });

  describe('B · masterPeekBribeDecision 校验与派发', () => {
    it('无 pendingPeekDecision → INVALID_MOVE', () => {
      const s = sceneBeforePeek();
      const r = callMove(s, 'masterPeekBribeDecision', [false], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('回合外响应 move：只有梦主能发，回合主人（看牌者）代发被行动权表拒绝', () => {
      // 看牌者是回合主人，梦主是回合外的响应者；决定权在梦主，看牌者不能替梦主决定
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 2], { currentPlayer: 'p1' }) as SetupState;
      const r = callMove(s1, 'masterPeekBribeDecision', [true], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
      // 梦主本人发则通过：清 pending + 挂 peekReveal
      const ok = callMove(s1, 'masterPeekBribeDecision', [true], { currentPlayer: 'pM' });
      expect(ok).not.toBe('INVALID_MOVE');
      const s = ok as SetupState;
      expect(s.pendingPeekDecision).toBeNull();
      expect(s.peekReveal).not.toBeNull();
    });

    it('skip 分支：不派贿赂，清 pendingPeekDecision，挂 peekReveal', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' }) as SetupState;
      const r = callMove(s1, 'masterPeekBribeDecision', [false], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.pendingPeekDecision).toBeNull();
      expect(s.peekReveal).toEqual({ peekerID: 'p1', revealKind: 'vault', vaultLayer: 3 });
      expect(s.peekedVaultsByPlayer).toEqual({ p1: { 3: 'coin' } });
      expect(s.players.p1!.bribeReceived).toBe(0);
      // 贿赂池状态无变化
      expect(s.bribePool.filter((b) => b.status === 'inPool').length).toBe(2);
    });

    it('deal 分支：派出 1 张贿赂 + 挂 peekReveal + bribeReceived + 1', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' }) as SetupState;
      // 随机：shuffleStrategy 保序 → 取第一个 inPool（bribe-fail-1）
      const r = callMove(s1, 'masterPeekBribeDecision', [true], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.pendingPeekDecision).toBeNull();
      expect(s.peekReveal).toEqual({ peekerID: 'p1', revealKind: 'vault', vaultLayer: 3 });
      expect(s.peekedVaultsByPlayer).toEqual({ p1: { 3: 'coin' } });
      expect(s.players.p1!.bribeReceived).toBe(1);
      // 池剩 1 张 inPool
      expect(s.bribePool.filter((b) => b.status === 'inPool').length).toBe(1);
      // bribe-fail-1 变 dealt 且 heldBy=p1
      const dealt = s.bribePool.find((b) => b.id === 'bribe-fail-1')!;
      expect(dealt.status).toBe('dealt');
      expect(dealt.heldBy).toBe('p1');
    });

    it('deal 分支命中 DEAL → peeker 阵营转 master', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' }) as SetupState;
      // 强制把 bribe-fail-1 先改成 dealt，让 shuffle 取到 bribe-deal-1
      const s2 = withBribes(s1, [
        { id: 'bribe-fail-1', kind: 'fail', status: 'dealt', heldBy: 'p2', originalOwnerId: 'p2' },
        { id: 'bribe-deal-1', kind: 'deal', status: 'inPool', heldBy: null, originalOwnerId: null },
      ]);
      const r = callMove(s2, 'masterPeekBribeDecision', [true], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.players.p1!.faction).toBe('master');
      const deal = s.bribePool.find((b) => b.id === 'bribe-deal-1')!;
      expect(deal.status).toBe('deal');
      expect(deal.heldBy).toBe('p1');
    });

    it('deal=true 但此时池里无 inPool（竞态）→ 当作 skip 处理（不 INVALID）', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' }) as SetupState;
      // 模拟竞态：把所有贿赂设成 dealt
      const s2 = {
        ...s1,
        bribePool: s1.bribePool.map((b) => ({
          ...b,
          status: 'dealt' as const,
          heldBy: 'p2',
          originalOwnerId: 'p2',
        })),
      };
      const r = callMove(s2, 'masterPeekBribeDecision', [true], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.peekReveal).not.toBeNull();
      expect(s.players.p1!.bribeReceived).toBe(0);
    });
  });

  describe('C · peekerAcknowledge 校验', () => {
    it('无 peekReveal → INVALID_MOVE', () => {
      const s = sceneBeforePeek();
      const r = callMove(s, 'peekerAcknowledge', [], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('调用者非 peekerID → INVALID_MOVE', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        peekReveal: { peekerID: 'p1', revealKind: 'vault' as const, vaultLayer: 3 },
      };
      const r = callMove(s, 'peekerAcknowledge', [], { currentPlayer: 'p2' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('确认旧存档已揭示的窗口：保留恢复后看到的这一层并推进计数', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        peekReveal: { peekerID: 'p1', revealKind: 'vault' as const, vaultLayer: 3 },
      };
      const mcBefore = s.moveCounter;
      const r = callMove(s, 'peekerAcknowledge', [], { currentPlayer: 'p1' });
      expect(r).not.toBe('INVALID_MOVE');
      const s2 = r as SetupState;
      expect(s2.peekReveal).toBeNull();
      expect(s2.moveCounter).toBe(mcBefore + 1);
      expect(s2.peekedVaultsByPlayer).toEqual({ p1: { 3: 'coin' } });
    });
  });

  describe('E · endActionPhase 阻断（防 bot 跳过窥视结算）', () => {
    it('pendingPeekDecision 挂起时 endActionPhase → INVALID_MOVE', () => {
      const s0 = withStandardBribes(sceneBeforePeek());
      const s1 = callMove(s0, 'playPeek', [PEEK_CARD, 3], { currentPlayer: 'p1' }) as SetupState;
      const r = callMove(s1, 'endActionPhase', [], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('peekReveal 挂起时 endActionPhase → INVALID_MOVE', () => {
      const s0 = sceneBeforePeek();
      const s = {
        ...s0,
        peekReveal: { peekerID: 'p1', revealKind: 'vault' as const, vaultLayer: 3 },
      };
      const r = callMove(s, 'endActionPhase', [], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });
  });
});

// -----------------------------------------------------------------------------
// 梦境窥视 效果② · 梦主查看一名盗梦者的所有贿赂牌
// 对照：docs/manual/04-action-cards.md 梦境窥视 效果②
//   "仅梦主使用，查看一名盗梦者的所有贿赂牌。"
//   使用目标："一名已被贿赂的盗梦者"
//
// 流程：
//   1. playPeekMaster(cardId, targetThiefID) — 梦主打出
//      - 校验：currentPlayer === dreamMasterID
//      - 校验：target.isAlive && target.faction === 'thief'
//      - 校验：target 持有至少 1 张贿赂牌（bribePool.some(b => b.heldBy === target)）
//      - 弃牌 + recordCardPlayed + 挂 peekReveal { revealKind: 'bribe', targetThiefID }
//   2. peekerAcknowledge() — 梦主确认查看完毕 → 清 peekReveal + moveCounter + 1
//
// 梦主看贿赂牌的视图授权，见 engine/matchView.test.ts 与 engine/matchView.leak.test.ts。
// -----------------------------------------------------------------------------

describe('OOT-03 · 梦境窥视效果② 梦主查看贿赂牌（F10 red test）', () => {
  /** 场景：pM 梦主手持 PEEK_CARD；p2 盗梦者已持 1 张 dealt 贿赂 */
  function sceneMasterPeek(): SetupState {
    const base = sceneBeforePeek();
    const s = {
      ...base,
      currentPlayerID: 'pM',
      players: {
        ...base.players,
        p1: { ...base.players.p1!, hand: [] },
        pM: { ...base.players.pM!, hand: [PEEK_CARD] },
      },
    };
    return withBribes(s, [
      { id: 'bribe-fail-1', kind: 'fail', status: 'dealt', heldBy: 'p2', originalOwnerId: 'p2' },
      { id: 'bribe-deal-1', kind: 'deal', status: 'inPool', heldBy: null, originalOwnerId: null },
    ]);
  }

  describe('A · playPeekMaster 校验与状态转移', () => {
    it('非梦主调用 → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        players: { ...s0.players, p1: { ...s0.players.p1!, hand: [PEEK_CARD] } },
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('梦主已死 → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        players: { ...s0.players, pM: { ...s0.players.pM!, isAlive: false, deathTurn: 1 } },
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('手中无 action_dream_peek → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = { ...s0, players: { ...s0.players, pM: { ...s0.players.pM!, hand: [] } } };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('cardId 不是 action_dream_peek → INVALID_MOVE', () => {
      const s = sceneMasterPeek();
      const r = callMove(s, 'playPeekMaster', ['action_shoot' as CardID, 'p2'], {
        currentPlayer: 'pM',
      });
      expect(r).toBe('INVALID_MOVE');
    });

    it('target 不存在 → INVALID_MOVE', () => {
      const s = sceneMasterPeek();
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'pX'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('target 是梦主自己 → INVALID_MOVE（不能指向梦主）', () => {
      const s = sceneMasterPeek();
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'pM'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('target 已死 → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        players: { ...s0.players, p2: { ...s0.players.p2!, isAlive: false, deathTurn: 1 } },
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('target 是 DEAL 背叛者：对外仍是盗梦者，与普通盗梦者一样被接受', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        players: { ...s0.players, p2: { ...s0.players.p2!, faction: 'master' as const } },
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
    });

    it('target 是梦主本人 → INVALID_MOVE', () => {
      const r = callMove(sceneMasterPeek(), 'playPeekMaster', [PEEK_CARD, 'pM'], {
        currentPlayer: 'pM',
      });
      expect(r).toBe('INVALID_MOVE');
    });

    it('target 未持有任何贿赂牌 → INVALID_MOVE（规则："已被贿赂的盗梦者"）', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        bribePool: s0.bribePool.map((b) =>
          b.id === 'bribe-fail-1'
            ? { ...b, heldBy: null, originalOwnerId: null, status: 'inPool' as const }
            : b,
        ),
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('已有 pendingPeekDecision → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = { ...s0, pendingPeekDecision: { peekerID: 'p1', targetLayer: 2 } };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('已有 peekReveal → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s = {
        ...s0,
        peekReveal: { peekerID: 'p1', revealKind: 'vault' as const, vaultLayer: 2 },
      };
      const r = callMove(s, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });

    it('成功：弃牌 + 挂 peekReveal.bribe + targetThiefID', () => {
      const s0 = sceneMasterPeek();
      const r = callMove(s0, 'playPeekMaster', [PEEK_CARD, 'p2'], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.peekReveal).toEqual({
        peekerID: 'pM',
        revealKind: 'bribe',
        targetThiefID: 'p2',
      });
      expect(s.pendingPeekDecision).toBeNull();
      expect(s.peekedVaultsByPlayer).toEqual({});
      // 梦主手牌少 1 张
      expect(s.players.pM!.hand).toEqual([]);
      // action_dream_peek 进弃牌堆
      expect(s.deck.discardPile).toContain(PEEK_CARD);
    });
  });

  describe('B · peekerAcknowledge 对 bribe 分支适用', () => {
    it('peekReveal.bribe 挂起时 pM 本人调用 → 成功清理', () => {
      const s0 = sceneMasterPeek();
      const s1 = callMove(s0, 'playPeekMaster', [PEEK_CARD, 'p2'], {
        currentPlayer: 'pM',
      }) as SetupState;
      const r = callMove(s1, 'peekerAcknowledge', [], { currentPlayer: 'pM' });
      expect(r).not.toBe('INVALID_MOVE');
      const s = r as SetupState;
      expect(s.peekReveal).toBeNull();
    });

    it('peekReveal.bribe 挂起时其他玩家调用 → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s1 = callMove(s0, 'playPeekMaster', [PEEK_CARD, 'p2'], {
        currentPlayer: 'pM',
      }) as SetupState;
      const r = callMove(s1, 'peekerAcknowledge', [], { currentPlayer: 'p1' });
      expect(r).toBe('INVALID_MOVE');
    });
  });

  describe('C · endActionPhase 阻断（bribe 分支）', () => {
    it('peekReveal.bribe 挂起时 endActionPhase → INVALID_MOVE', () => {
      const s0 = sceneMasterPeek();
      const s1 = callMove(s0, 'playPeekMaster', [PEEK_CARD, 'p2'], {
        currentPlayer: 'pM',
      }) as SetupState;
      const r = callMove(s1, 'endActionPhase', [], { currentPlayer: 'pM' });
      expect(r).toBe('INVALID_MOVE');
    });
  });
});
