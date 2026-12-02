// 日冕的实战结算。对照 docs/manual/05-dream-thieves.md:13-16 和 docs/manual/06-dream-master.md。
import type { CardID } from '@icgame/shared';
import { describe, expect, it } from 'vitest';
import { getTurnDrawCount } from './engine/limits.js';
import { listAwaiting } from './engine/actionRights.js';
import { viewFor } from './engine/matchView.js';
import { assertInvariants } from './invariants.js';
import { rollShootOutcome } from './moves/shootResolution.js';
import type { SetupState } from './setup.js';
import { movePlayerToLayer, setLayerHeartLock } from './stateOps.js';
import {
  callMove,
  createTestState,
  expectMoveOk,
  withBribes,
  withHand,
} from './testing/fixtures.js';

const unlock = 'action_unlock';
const kick = 'action_kick';
const transit = 'action_dream_transit';

function scene(master: CardID, hand: CardID[] = [unlock, kick]): SetupState {
  const G = createTestState({ phase: 'playing', turnPhase: 'action', turnNumber: 2 });
  G.players.p1!.characterId = 'thief_apollo';
  G.players.pM!.characterId = master;
  for (const id of G.playerOrder) G.players[id]!.hand = [unlock, kick];
  G.deck.cards = Array.from({ length: 24 }, () => kick);
  return withHand(G, 'p1', hand);
}

function beforeOpen(master: CardID): SetupState {
  let G = scene(master);
  G = movePlayerToLayer(G, 'p1', 2);
  G.layers[2]!.heartLockValue = 1;
  return call(G, 'playUnlock', [unlock]);
}

function call(G: SetupState, move: string, args: unknown[] = [], actor = G.currentPlayerID) {
  const result = callMove(G, move, args, { currentPlayer: actor, autoRoll: false });
  expectMoveOk(result);
  return result;
}

describe('阿波罗·日冕', () => {
  it('盛夏充盈按剩余贿赂数额外抽牌，其他盗梦者只受世界观影响', () => {
    const G = withBribes(scene('dm_midsummer'), [{}, {}, { status: 'dealt', heldBy: 'p2' }]);
    expect(getTurnDrawCount(G, 'p1', null)).toBe(5);
    expect(getTurnDrawCount(G, 'p2', null)).toBe(3);
    expect(getTurnDrawCount({ ...G, currentPlayerID: 'p2' }, 'p1', null)).toBe(3);
    expect(getTurnDrawCount(G, 'pM', null)).toBe(4);
  });

  it('黑洞倒流在自己的抽牌阶段自动恢复未打开金库的心锁', () => {
    const G = { ...scene('dm_black_hole'), turnPhase: 'draw' } as const;
    G.layers[1]!.heartLockValue = 1;
    G.layers[2]!.heartLockValue = 0;
    G.vaults[1]!.isOpened = true;
    expect(call(G, 'skipDraw').layers[1]!.heartLockValue).toBe(3);
    expect(call(G, 'skipDraw').layers[2]!.heartLockValue).toBe(0);
    expect(call({ ...G, currentPlayerID: 'p2' }, 'skipDraw').layers[1]!.heartLockValue).toBe(1);
    expect(
      call({ ...G, mazeState: { mazedPlayerID: 'p1', untilTurnNumber: 2 } }, 'skipDraw').layers[1]!
        .heartLockValue,
    ).toBe(1);
  });

  it('冥王业火用发动前的手牌数判断，自己剩一张时可以受益', () => {
    const G = scene('dm_pluto_hell');
    expect(callMove(G, 'usePlutoBurning', [kick])).toBe('INVALID_MOVE');
    const short = withHand(G, 'p1', [kick]);
    expect(call(short, 'usePlutoBurning', [kick]).players.p1!.hand).toEqual([kick, kick]);
    expect(call({ ...short, turnPhase: 'draw' }, 'usePlutoBurning', [kick]).turnPhase).toBe('draw');
    expect(
      callMove({ ...short, currentPlayerID: 'p2' }, 'usePlutoBurning', [kick], {
        currentPlayer: 'p1',
      }),
    ).toBe('INVALID_MOVE');
    expect(
      callMove(
        {
          ...short,
          mazeState: { mazedPlayerID: 'p1', untilTurnNumber: 2 },
        },
        'usePlutoBurning',
        [kick],
      ),
    ).toBe('INVALID_MOVE');
  });

  it('火星杀戮弃解封发动盖着的梦魇，参数仍由规则指定的梦主选择', () => {
    const G = scene('dm_mars_battlefield');
    G.layers[1]!.nightmareId = 'nightmare_despair_storm';
    const next = call(G, 'useMarsKill', [1]);
    expect(next.deck.cards).toHaveLength(14);
    expect(next.players.p1!.hand).toEqual([kick]);
    G.layers[1]!.nightmareId = 'nightmare_echo';
    const pending = call(G, 'useMarsKill', [1, { targetLayer: 4, action: 'add' }]);
    expect(pending.pendingNightmareParams?.activatorID).toBe('p1');
    expect(viewFor(G, 'p1', { gameOver: false }).layers[1]?.nightmareId).toBeNull();
    expect(callMove(pending, 'resolveNightmareParams', [{ targetLayer: 4, action: 'add' }])).toBe(
      'INVALID_MOVE',
    );
    expect(
      call(pending, 'resolveNightmareParams', [{ targetLayer: 1, action: 'add' }], 'pM').layers[1]!
        .heartLockValue,
    ).toBe(6);
  });

  it('密道传送可选择背叛者，限次只写在技能使用者身上', () => {
    const G = scene('dm_secret_passage', [transit, transit, transit]);
    G.players.p2!.faction = 'master';
    const once = call(G, 'playSecretPassageTeleport', ['p2', transit]);
    expect(once.players.p2!.currentLayer).toBe(0);
    expect(once.players.p2!.hand).toEqual([unlock, kick]);
    const twice = call(once, 'playSecretPassageTeleport', ['p3', transit]);
    expect(callMove(twice, 'playSecretPassageTeleport', ['p4', transit])).toBe('INVALID_MOVE');
    expect(twice.players.pM!.skillUsedThisTurn).toEqual({});
  });

  it('天王星权力按公共贿赂池上限移动盗梦者一次，技能移层本身不触发行动牌世界观', () => {
    const G = withBribes(scene('dm_uranus_firmament'), [{}]);
    const next = call(G, 'useUranusPower', ['p2', 3]);
    expect(next.players.p2!.currentLayer).toBe(3);
    expect(next.deck.cards).toHaveLength(24);
    expect(callMove(next, 'useUranusPower', ['p2', 4])).toBe('INVALID_MOVE');
  });

  it('金星重影在出牌前取得同名牌，次数按玩家隔离', () => {
    const G = scene('dm_venus_mirror');
    const next = call(G, 'useVenusDouble', [[kick]]);
    expect(next.players.p1!.hand).toHaveLength(6);
    expect(next.players.pM!.skillUsedThisTurn).toEqual({});
    expect(callMove(next, 'useVenusDouble', [[kick]])).toBe('INVALID_MOVE');
    expect(callMove({ ...G, playedCardsThisTurn: [unlock] }, 'useVenusDouble', [[kick]])).toBe(
      'INVALID_MOVE',
    );
  });

  it('要塞冷酷在自己出牌阶段换层后获得机会，无实体牌且次数与梦主分开', () => {
    const G = scene('dm_fortress', [transit]);
    const moved = call(G, 'playDreamTransit', [transit, 2]);
    const next = call(moved, 'useFortressColdness', ['p2']);
    expect(next.pendingDiceRoll?.rollers).toEqual(['p2']);
    expect(next.players.p1!.skillUsedThisTurn['dm_fortress.skill_0']).toBe(1);
    expect(next.players.pM!.skillUsedThisTurn).toEqual({});
    expect(callMove(moved, 'useFortressColdness', ['pM'])).toBe('INVALID_MOVE');
    expect(callMove(movePlayerToLayer(G, 'p1', 2), 'useFortressColdness', ['p1'])).toBe(
      'INVALID_MOVE',
    );
    expect(
      callMove({ ...moved, currentPlayerID: 'p2' }, 'useFortressColdness', ['p3'], {
        currentPlayer: 'p1',
      }),
    ).toBe('INVALID_MOVE');
  });

  it('棋局优先询问阿波罗一次，易位后在原层开库，金币决策仍由梦主作出', () => {
    let G = beforeOpen('dm_chess');
    for (const actor of G.pendingResponseWindow!.responders) G = call(G, 'passResponse', [], actor);
    expect(listAwaiting(G).find((w) => w.field === 'pendingChessTranspose')?.actors).toEqual([
      'p1',
    ]);
    expect(callMove(G, 'respondChessTranspose', [], { currentPlayer: 'pM' })).toBe('INVALID_MOVE');
    expect(callMove(G, 'respondChessTranspose', [3, 4])).toBe('INVALID_MOVE');
    const next = call(G, 'respondChessTranspose', [2, 3]);
    expect(next.vaults.find((v) => v.layer === 2)).toMatchObject({ id: 'v-3', isOpened: true });
    expect(next.players.p1!.skillUsedThisGame['dm_chess.skill_0']).toBe(1);
    expect(next.players.pM!.skillUsedThisGame).toEqual({});
  });

  it('木星雷霆只在自己回合生效，骰值不享有梦主的 M4 修正', () => {
    const G = movePlayerToLayer(movePlayerToLayer(scene('dm_jupiter_peak'), 'p1', 4), 'p2', 4);
    const shot = (S: SetupState, roll: number) =>
      rollShootOutcome(
        S,
        'p1',
        'p2',
        'action_shoot',
        { deathFaces: [1], moveFaces: [2, 3, 4] },
        { D6: () => roll, Die: () => roll, Shuffle: (a) => a },
      );
    expect(shot(G, 3).result).toBe('kill');
    expect(shot(G, 4)).toMatchObject({ result: 'move', settledRoll: 4 });
    expect(shot({ ...G, currentPlayerID: 'p2' }, 3).result).toBe('move');
  });

  it('土星律令可作废其他玩家打出的抵消牌，原解封继续等待其余人', () => {
    const play = call(scene('dm_saturn_territory', [unlock, unlock]), 'playUnlock', [unlock]);
    const G = call(play, 'respondSaturnDecree', [null], 'pM');
    const pending = call(G, 'respondCancelUnlock', [], 'p2');
    expect(pending.pendingSaturnDecree).toMatchObject({ masterID: 'p1', userID: 'p2' });
    expect(
      listAwaiting(pending)
        .filter((w) => w.blocking)
        .map((w) => w.actors),
    ).toEqual([['p1']]);
    expect(viewFor(pending, 'p2', { gameOver: false }).pendingResponseWindow).toBeNull();
    expect(() => assertInvariants(pending)).not.toThrow();
    expect(callMove(pending, 'passResponse', [], { currentPlayer: 'p3' })).toBe('INVALID_MOVE');
    const next = call(pending, 'respondSaturnDecree', [unlock]);
    expect(next.players.p1!.hand).toEqual([kick]);
    expect(next.players.p2!.hand).toEqual([kick]);
    expect(next.pendingUnlock?.playerID).toBe('p1');
    expect(next.pendingResponseWindow?.responded).toEqual(['p2']);
    expect(call(pending, 'respondSaturnDecree', [null]).pendingUnlock).toBeNull();
  });

  it('水星逆流先取得另一同层受贿者的响应解封，自己出的牌仍在弃牌堆', () => {
    const G = scene('dm_mercury_route', [unlock]);
    G.players.p1!.bribeReceived = 1;
    G.players.p2!.bribeReceived = 1;
    const open = call(G, 'playUnlock', [unlock]);
    expect(open.players.p1!.hand).toEqual([]);
    const next = call(open, 'respondCancelUnlock', [], 'p2');
    expect(next.players.p1!.hand).toEqual([unlock]);
    expect(next.deck.discardPile).toEqual([unlock]);
    expect(next.pendingUnlock).toBeNull();
    expect(next.players.p1!.skillUsedThisTurn['dm_mercury_route.skill_0']).toBe(1);
  });

  it('海王星风暴在减锁或结算时间风暴时各弃一次，梦主和日冕同时有效也只结算一次', () => {
    const G = scene('dm_neptune_ocean');
    expect(setLayerHeartLock(G, 1, 1).deck.cards).toHaveLength(19);
    expect(
      setLayerHeartLock(
        {
          ...G,
          mazeState: { mazedPlayerID: 'pM', untilTurnNumber: 2 },
        },
        1,
        1,
      ).deck.cards,
    ).toHaveLength(19);
    expect(
      setLayerHeartLock(
        {
          ...G,
          currentPlayerID: 'p2',
          mazeState: { mazedPlayerID: 'pM', untilTurnNumber: 2 },
        },
        1,
        1,
      ).deck.cards,
    ).toHaveLength(24);
    const storm = withHand(G, 'p1', ['action_time_storm']);
    expect(
      call({ ...storm, turnPhase: 'discard' }, 'doDiscard', [['action_time_storm']]).deck.cards,
    ).toHaveLength(9);
  });

  it('港口开一个金币库只开一道海啸骰门，含背叛者，掷完不会再掷一次', () => {
    let G = beforeOpen('dm_harbor');
    G.players.p2!.faction = 'master';
    G.mazeState = { mazedPlayerID: 'pM', untilTurnNumber: 2 };
    for (const actor of G.pendingResponseWindow!.responders) G = call(G, 'passResponse', [], actor);
    expect(G.pendingDiceRoll?.rollers).toEqual(['p1', 'p2', 'p3', 'p4']);
    for (const actor of G.pendingDiceRoll!.rollers) {
      const rolled = callMove(G, 'rollDice', [], {
        currentPlayer: actor,
        rolls: [6],
        autoRoll: false,
      });
      expectMoveOk(rolled);
      G = rolled;
    }
    expect(G.pendingDiceRoll).toBeNull();
  });

  it('皇城重金只在梦主派发贿赂时生效，阿波罗无权选贿赂牌', () => {
    const G = scene('dm_imperial_city');
    expect(callMove(G, 'masterVaultDecision', ['bribe', 0])).toBe('INVALID_MOVE');
    expect(callMove(G, 'dreamMasterMove', [2])).toBe('INVALID_MOVE');
  });
});
