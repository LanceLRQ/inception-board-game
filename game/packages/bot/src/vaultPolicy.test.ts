import { describe, expect, it } from 'vitest';
import type { CardID } from '@icgame/shared';
import { applyMove } from '@icgame/game-engine/runner';
import { viewFor } from '@icgame/game-engine';
import { actionScene, game, seatIds } from './playScene.js';
import { nextAutoAction } from './autoAction.js';
import { vaultDecisionPlan } from './vaultPolicy.js';

/** 第二层刚开金币库，第三层是只剩一锁的秘密。 */
function openedCoin(nightmare: CardID | null) {
  const s = actionScene({
    actor: 0,
    locks: { 2: 0, 3: 1 },
    seats: {
      t0: { layer: 2, hand: [] },
      t1: { layer: 2, hand: ['action_shoot'] },
      master: { layer: 4, hand: [] },
    },
  });
  const {
    master,
    thieves: [opener],
  } = seatIds(s.G);
  for (const vault of s.G.vaults) {
    vault.contentType = vault.layer === 3 ? 'secret' : 'coin';
    vault.isOpened = vault.layer === 2;
    vault.openedBy = vault.isOpened ? opener! : null;
  }
  s.G.layers[2]!.nightmareId = nightmare;
  s.G.pendingVaultDecision = { layer: 2, openerID: opener! };
  return { s, master };
}

describe('金币金库的梦主策略', () => {
  it.each([
    ['nightmare_despair_storm', []],
    ['nightmare_vortex', []],
    ['nightmare_space_fall', []],
    ['nightmare_hunger_bite', []],
    ['nightmare_echo', [{ targetLayer: 3, action: 'restore' }]],
    ['nightmare_plague', [{ bribedTargets: [] }]],
  ] as const)('%s 在有利局面合法发动，所有候选均可结算', (nightmare, params) => {
    const { s, master } = openedCoin(nightmare);
    s.G.deck.cards = s.G.deck.cards.slice(0, 9);
    for (const pool of [s.G.bribePool, []]) {
      s.G.bribePool = pool;
      const view = viewFor(s.G, master, { gameOver: false });
      const plans = vaultDecisionPlan(view);
      expect(plans[0]?.args).toEqual(['nightmare', ...params]);
      for (const p of plans) {
        const r = applyMove(game, s, { playerID: master, move: p.move, args: p.args });
        expect(r.ok, p.args.join(',')).toBe(true);
        if (r.ok) expect(r.state.G.pendingVaultDecision).toBeNull();
      }
      const a = nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [master] });
      expect(a).toMatchObject({
        playerID: master,
        move: 'masterVaultDecision',
        args: plans[0]!.args,
      });
      const fallback = nextAutoAction(s, { humanPlayerIDs: [] });
      expect(fallback?.args).toEqual([pool.length ? 'bribe' : 'discard']);
    }
  });
  it.each([null, 'nightmare_plague'] as const)(
    '没有梦魇或无人受瘟疫影响时，转为派贿赂或弃掉 %s',
    (nightmare) => {
      const { s, master } = openedCoin(nightmare);
      for (const p of Object.values(s.G.players)) p.bribeReceived = 1;
      for (const pool of [s.G.bribePool, []]) {
        s.G.bribePool = pool;
        const a = nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [master] })!;
        expect(a.args).toEqual([pool.length ? 'bribe' : 'discard']);
        expect(applyMove(game, s, a).ok).toBe(true);
      }
    },
  );
  it('通常优先派贿赂，池空才发动收益较低的风暴', () => {
    const { s, master } = openedCoin('nightmare_despair_storm');
    expect(nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [master] })?.args).toEqual([
      'bribe',
    ]);
    s.G.bribePool = [];
    expect(nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [master] })?.args).toEqual([
      'nightmare',
    ]);
  });
});
