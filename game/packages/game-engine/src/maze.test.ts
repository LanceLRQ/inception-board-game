// docs/manual/05-dream-thieves.md 筑梦师：分别核对目标免疫、本人出牌、角色技能与解除时点。
import { describe, expect, it } from 'vitest';
import type { SetupState } from './setup.js';
import { callMove, expectMoveOk, withHand } from './testing/fixtures.js';
import { scenarioActionPhase } from './testing/scenarios.js';
import { playingTurn } from './turnHooks.js';

const trap = (G: SetupState, player: string): SetupState => ({
  ...G,
  mazeState: { mazedPlayerID: player, untilTurnNumber: 99 },
});

describe('迷宫', () => {
  const shotCards = [
    ['playShoot', 'action_shoot'],
    ['playShootAssassin', 'action_shoot_assassin'],
    ['playShootDrill', 'action_shoot_drill'],
    ['playShootBurst', 'action_shoot_burst'],
    ['playShootDreamTransit', 'action_shoot_dream_transit'],
  ] as const;

  it.each(shotCards)('%s 可以由困者射击，不能射击困者', (move, card) => {
    const G = withHand(scenarioActionPhase(), 'p1', [card, 'action_death_decree_3']);
    const args =
      move === 'playShootDreamTransit'
        ? [card, 'shoot', 'p2', 'action_death_decree_3']
        : ['p2', card, 'action_death_decree_3'];
    expectMoveOk(callMove(trap(G, 'p1'), move, args));
    expect(callMove(trap(G, 'p2'), move, args)).toBe('INVALID_MOVE');
  });

  it.each([
    ['playGravity', 'action_gravity', ['pM', 'p2']],
    ['playShift', 'action_shift', 'p2'],
    ['playResonance', 'action_resonance', 'p2'],
    ['playKick', 'action_kick', 'p2'],
    ['playTelekinesis', 'action_telekinesis', 'p2'],
  ] as const)('%s 不能指定困者', (move, card, to) => {
    const G = withHand(scenarioActionPhase(), 'p1', [card]);
    expectMoveOk(callMove(G, move, [card, to]));
    expect(callMove(trap(G, 'p2'), move, [card, to])).toBe('INVALID_MOVE');
  });

  it('本人移动和嫁接被禁，念力牵引、解封、时间风暴、梦境窥视仍可打出', () => {
    const G = trap(
      withHand(scenarioActionPhase(), 'p1', [
        'action_graft',
        'action_dream_transit',
        'action_shoot_dream_transit',
        'action_telekinesis',
        'action_unlock',
        'action_time_storm',
        'action_dream_peek',
      ]),
      'p1',
    );
    expect(callMove(G, 'playGraft', ['action_graft'])).toBe('INVALID_MOVE');
    expect(callMove(G, 'playDreamTransit', ['action_dream_transit', 2])).toBe('INVALID_MOVE');
    expect(callMove(G, 'playShootDreamTransit', ['action_shoot_dream_transit', 'transit', 2])).toBe(
      'INVALID_MOVE',
    );
    expectMoveOk(callMove(G, 'playTelekinesis', ['action_telekinesis', 'p2']));
    expectMoveOk(callMove(G, 'playUnlock', ['action_unlock']));
    expectMoveOk(callMove(G, 'playTimeStorm', ['action_time_storm']));
    expectMoveOk(callMove(G, 'playPeek', ['action_dream_peek', 2]));
  });

  it('被困的梦主可窥视别人，其他人打出的梦魇仍影响迷宫内的玩家', () => {
    const G = withHand(scenarioActionPhase(), 'pM', ['action_dream_peek']);
    G.currentPlayerID = 'pM';
    G.bribePool = [{ id: 'b', status: 'dealt', kind: 'fail', heldBy: 'p2', originalOwnerId: 'pM' }];
    expectMoveOk(callMove(trap(G, 'pM'), 'playPeekMaster', ['action_dream_peek', 'p2']));
    expect(callMove(trap(G, 'p2'), 'playPeekMaster', ['action_dream_peek', 'p2'])).toBe(
      'INVALID_MOVE',
    );
    G.layers[1]!.nightmareId = 'nightmare_hunger_bite';
    G.layers[1]!.nightmareRevealed = true;
    const next = callMove(trap(G, 'p2'), 'masterActivateNightmare', [1]);
    expectMoveOk(next);
    expect(next.players.p2!.currentLayer).toBe(0);
  });

  it('被困双子不能启动技能，处女不因别人掷出六点开启响应', () => {
    const G = withHand(scenarioActionPhase(), 'p1', ['action_shoot']);
    G.players.p2!.characterId = 'thief_virgo';
    G.players.pM!.characterId = 'dm_chess';
    const awake = callMove(G, 'playShoot', ['pM', 'action_shoot'], { rolls: [6] });
    expectMoveOk(awake);
    expect(awake.pendingVirgoChoice?.virgoID).toBe('p2');
    const result = callMove(trap(G, 'p2'), 'playShoot', ['pM', 'action_shoot'], { rolls: [6] });
    expectMoveOk(result);
    expect(result.pendingVirgoChoice).toBeNull();
    G.players.p1!.characterId = 'thief_gemini';
    G.turnPhase = 'discard';
    G.players.pM!.currentLayer = 2;
    expectMoveOk(callMove(G, 'playGeminiSync', []));
    expect(callMove(trap(G, 'p1'), 'playGeminiSync', [])).toBe('INVALID_MOVE');
  });

  it.each(['thief_scorpius', 'thief_taurus', 'thief_soul_sculptor'])(
    '%s 的 SHOOT 仍结算，但被困时不应要求选择发动技能',
    (character) => {
      const G = withHand(scenarioActionPhase(), 'p1', ['action_shoot']);
      G.players.p1!.characterId = character;
      const awake = callMove(G, 'playShoot', ['p2', 'action_shoot'], { rolls: [4] });
      expectMoveOk(awake);
      expect(awake.pendingShootSkillChoice?.shooterID).toBe('p1');
      const result = callMove(trap(G, 'p1'), 'playShoot', ['p2', 'action_shoot'], { rolls: [4] });
      expectMoveOk(result);
      expect(result.pendingShootSkillChoice).toBeNull();
      expect(result.players.p2!.currentLayer).toBe(2);
    },
  );

  it('格林射线、要塞、镜界复制 SHOOT 在花费代价或掷骰前拒绝迷宫目标', () => {
    const G = withHand(scenarioActionPhase(), 'p1', ['action_dream_transit', 'action_shoot']);
    G.players.p1!.characterId = 'thief_green_ray';
    const args = ['action_shoot', 'p2', 1];
    expectMoveOk(callMove(G, 'playGreenRayArrest', args));
    expect(callMove(trap(G, 'p2'), 'playGreenRayArrest', args)).toBe('INVALID_MOVE');
    G.currentPlayerID = 'pM';
    G.players.pM!.skillUsedThisTurn['dm_fortress.skill_0.chances'] = 1;
    expectMoveOk(callMove(G, 'useFortressColdness', ['p2']));
    expect(callMove(trap(G, 'p2'), 'useFortressColdness', ['p2'])).toBe('INVALID_MOVE');
    G.currentPlayerID = 'p1';
    G.players.pM!.characterId = 'dm_venus_mirror';
    G.playedCardsThisTurn = ['action_shoot'];
    const mirror = ['p2', ['action_dream_transit', 'action_shoot']];
    expectMoveOk(callMove(G, 'useVenusMirrorWorld', mirror));
    expect(callMove(trap(G, 'p2'), 'useVenusMirrorWorld', mirror)).toBe('INVALID_MOVE');
  });

  it.each(['thief_athena', 'thief_pisces'])('%s 被困不会生成抵达目标时的技能应答', (character) => {
    const G = withHand(scenarioActionPhase(), 'p1', ['action_shoot']);
    G.players.p2!.characterId = character;
    G.deck.discardPile = ['action_kick'];
    const shoot = ['p2', 'action_shoot'];
    const awake = callMove(G, 'playShoot', shoot);
    expectMoveOk(awake);
    expect(awake.pendingAthenaWit ?? awake.pendingShootResponse).toBeTruthy();
    expect(callMove(trap(G, 'p2'), 'playShoot', shoot)).toBe('INVALID_MOVE');
  });

  it('被困者可打梦魇解封，发动后自己也承受梦魇效果', () => {
    const G = trap(withHand(scenarioActionPhase(), 'p1', ['action_nightmare_unlock']), 'p1');
    G.layers[1]!.nightmareId = 'nightmare_hunger_bite';
    const pending = callMove(G, 'playNightmareUnlock', ['action_nightmare_unlock', 1]);
    expectMoveOk(pending);
    const result = callMove(pending, 'respondNightmareUnlock', ['activate']);
    expectMoveOk(result);
    expect(result.players.p1!.currentLayer).toBe(0);
  });

  it('目标自己的回合结束时解除，也能处理旧快照中估算的回合号', () => {
    const G = trap(scenarioActionPhase(), 'p2');
    const finish = (currentPlayer: string) =>
      playingTurn.onEnd({
        G,
        ctx: {
          currentPlayer,
          playOrder: G.playerOrder,
          numPlayers: 3,
          playOrderPos: G.playerOrder.indexOf(currentPlayer),
        },
      });
    expect(finish('p1').mazeState?.mazedPlayerID).toBe('p2');
    expect(finish('p2').mazeState).toBeNull();
  });
});
