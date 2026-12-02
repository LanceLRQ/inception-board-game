// 从对局的正常自动行动入口验证策略。每个出牌和应答都要由实际运行器接受。
import { describe, expect, it } from 'vitest';
import { applyMove } from '@icgame/game-engine/runner';
import { viewFor } from '@icgame/game-engine';
import { planActionPlays } from './actionPolicy.js';
import { nextAutoAction } from './autoAction.js';
import { actionScene, game, seatIds, type State } from './playScene.js';

const unlock = 'action_unlock';
const shoot = 'action_shoot';
const kick = 'action_kick';
const pull = 'action_telekinesis';
const transit = 'action_dream_transit';
const peek = 'action_dream_peek';

function step(s: State, id: string, move: string, args: unknown[]) {
  const a = nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [id] });
  expect(a).toMatchObject({ playerID: id, move, args });
  const result = applyMove(game, s, a!);
  if (!result.ok) throw new Error(`${move} 被拒绝：${result.reason}`);
  return result.state;
}

describe('背叛者按本人的秘密阵营行动', () => {
  it('在迷失层弃最便宜的两张牌复活，存活时优先造物、射解封多的人', () => {
    const s = actionScene({
      actor: 0,
      seats: {
        t0: { layer: 2, limbo: true, hand: ['action_graft', kick, unlock] },
        master: { layer: 2, hand: [] },
      },
    });
    const id = s.ctx.currentPlayer;
    s.G.players[id]!.faction = 'master';
    const revived = step(s, id, 'playRevive', [null, ['action_graft', kick]]);
    expect(revived.G.players[id]!.isAlive).toBe(true);
    step(revived, id, 'endActionPhase', []);

    const fight = actionScene({
      actor: 0,
      seats: {
        t0: { layer: 2, hand: [unlock, shoot, 'action_creation'] },
        t1: { layer: 2, hand: [] },
        t2: { layer: 2, hand: [] },
        master: { layer: 2, hand: [] },
      },
    });
    const [bot, , danger] = seatIds(fight.G).thieves;
    fight.G.players[bot!]!.faction = 'master';
    fight.G.players[danger!]!.unlockCount = 3;
    step(fight, bot!, 'playCreation', ['action_creation']);
    fight.G.players[bot!]!.hand = [unlock, shoot];
    step(fight, bot!, 'playShoot', [danger, shoot]);
  });

  it('没有同层对手时穿梭去相邻盗梦者所在层', () => {
    const s = actionScene({
      actor: 0,
      rest: 'limbo',
      seats: {
        t0: { layer: 1, hand: [transit, unlock] },
        t1: { layer: 2, hand: [] },
        master: { layer: 1, hand: [] },
      },
    });
    s.G.players[s.ctx.currentPlayer]!.faction = 'master';
    step(s, s.ctx.currentPlayer, 'playDreamTransit', [transit, 2]);
  });

  it.each([
    [3, 2, 'passResponse'],
    [2, 0, 'passResponse'],
    [2, 2, 'respondCancelUnlock'],
    [1, 0, 'respondCancelUnlock'],
  ] as const)('心锁 %i，解封者累计解封 %i，应答 %s', (lock, count, move) => {
    const s = actionScene({
      actor: 0,
      locks: { 2: lock },
      seats: { t0: { layer: 2, hand: [unlock] }, t1: { layer: 2, hand: [unlock] } },
    });
    const [user, bot] = seatIds(s.G).thieves;
    s.G.players[bot!]!.faction = 'master';
    s.G.players[user!]!.unlockCount = count;
    const next = step(s, user!, 'playUnlock', [unlock]);
    const window = next.G.pendingResponseWindow!;
    window.responded = window.responders.filter((id) => id !== bot);
    step(next, bot!, move, []);
  });
});

describe('梦主的移动与战术牌', () => {
  it.each([
    [transit, 'playDreamTransit', [transit, 3]],
    [
      'action_shoot_dream_transit',
      'playShootDreamTransit',
      ['action_shoot_dream_transit', 'transit', 3],
    ],
  ] as const)('先免费走一步，再用 %s 从第二层追到第三层', (card, move, args) => {
    const s = actionScene({
      actor: 'master',
      rest: 'limbo',
      seats: { master: { layer: 1, hand: [card] }, t0: { layer: 3, hand: [] } },
    });
    const master = s.G.dreamMasterID;
    const next = step(s, master, 'dreamMasterMove', [2]);
    step(next, master, move, [...args]);
  });
  it('念力拉到同层后接 SHOOT', () => {
    const s = actionScene({
      actor: 'master',
      rest: 'limbo',
      seats: { master: { layer: 1, hand: [shoot, pull] }, t0: { layer: 4, hand: [] } },
    });
    const {
      master,
      thieves: [target],
    } = seatIds(s.G);
    const moved = step(s, master, 'dreamMasterMove', [2]);
    const together = step(moved, master, 'playTelekinesis', [pull, target]);
    step(together, master, 'playShoot', [target, shoot]);
  });
  it('KICK 把盗梦者换离最后一锁，牌库仅剩十张时优先风暴取胜', () => {
    const s = actionScene({
      actor: 'master',
      rest: 'limbo',
      locks: { 4: 1 },
      seats: {
        master: { layer: 1, hand: [kick, 'action_time_storm'] },
        t0: { layer: 4, hand: [] },
      },
    });
    const {
      master,
      thieves: [target],
    } = seatIds(s.G);
    const next = step(s, master, 'playKick', [kick, target]);
    expect(next.G.players[target!]!.currentLayer).toBe(1);
    s.G.deck.cards = s.G.deck.cards.slice(0, 10);
    expect(step(s, master, 'playTimeStorm', ['action_time_storm']).ctx.gameover).toMatchObject({
      winner: 'master',
    });
  });
});

describe('盗梦者记忆与配合', () => {
  it('只使用本人窥视过的秘密；先朝秘密移动，抵达秘密层后解封', () => {
    const s = actionScene({
      actor: 0,
      seats: { t0: { layer: 1, hand: [transit, unlock] } },
      locks: { 1: 2, 2: 1 },
    });
    const [me, other] = seatIds(s.G).thieves;
    s.G.peekedVaultsByPlayer = { [other!]: { 2: 'secret' } };
    const plan = () => planActionPlays(viewFor(s.G, me!, { gameOver: false }), me!);
    const original = plan();
    s.G.vaults.forEach((v) => {
      v.contentType = v.layer === 2 ? 'secret' : 'coin';
    });
    expect(plan()).toEqual(original);
    expect(plan()[0]?.move).toBe('playUnlock');
    s.G.peekedVaultsByPlayer[me!] = { 2: 'secret' };
    const moved = step(s, me!, 'playDreamTransit', [transit, 2]);
    step(moved, me!, 'playUnlock', [unlock]);
  });

  it('窥视排除已开、本人已知的金库，再选锁最少的未知层', () => {
    const s = actionScene({
      actor: 0,
      locks: { 1: 2, 2: 1, 3: 3, 4: 1 },
      seats: { t0: { layer: 1, hand: [peek] } },
    });
    const id = s.ctx.currentPlayer;
    s.G.vaults.find((v) => v.layer === 2)!.isOpened = true;
    s.G.peekedVaultsByPlayer[id] = { 4: 'coin' };
    step(s, id, 'playPeek', [peek, 1]);
  });

  it('与梦主同层时可跟另一座位换去没有梦主的低锁层', () => {
    const s = actionScene({
      actor: 0,
      locks: { 3: 1 },
      seats: {
        t0: { layer: 2, hand: [kick] },
        t1: { layer: 3, hand: [] },
        master: { layer: 2, hand: [] },
      },
    });
    const [id, other] = seatIds(s.G).thieves;
    expect(step(s, id!, 'playKick', [kick, other]).G.players[id!]!.currentLayer).toBe(3);
  });

  it('在异层时可以 KICK 梦主、拉走梦主保护队友，或在秘密层拉队友来解封', () => {
    const s = actionScene({
      actor: 0,
      locks: { 3: 1 },
      seats: {
        t0: { layer: 1, hand: [kick] },
        t1: { layer: 3, hand: [unlock] },
        master: { layer: 3, hand: [] },
      },
    });
    const {
      master,
      thieves: [id, ally],
    } = seatIds(s.G);
    step(s, id!, 'playKick', [kick, master]);
    s.G.players[id!]!.hand = [pull];
    expect(step(s, id!, 'playTelekinesis', [pull, master]).G.players[master]!.currentLayer).toBe(1);
    s.G.peekedVaultsByPlayer[id!] = { 1: 'secret' };
    s.G.layers[3]!.heartLockValue = 3;
    expect(step(s, id!, 'playTelekinesis', [pull, ally]).G.players[ally!]!.currentLayer).toBe(1);
  });
});

describe('回合外角色应答', () => {
  it.each([
    [1, 'respondShootPass'],
    [2, 'respondShootEvade'],
    [3, 'respondShootEvade'],
    [4, 'respondShootEvade'],
  ] as const)('双鱼在第 %i 层选 %s', (layer, move) => {
    const s = actionScene({
      actor: 0,
      seats: { t0: { layer, hand: [shoot] }, t1: { layer, hand: [] } },
    });
    const [shooter, target] = seatIds(s.G).thieves;
    s.G.players[shooter!]!.characterId = 'thief_pointman';
    s.G.players[target!]!.characterId = 'thief_pisces';
    const shot = applyMove(game, s, {
      move: 'playShoot',
      playerID: shooter!,
      args: [target, shoot],
    });
    if (!shot.ok) throw new Error(shot.reason);
    expect(nextAutoAction(shot.state, { humanPlayerIDs: [] })?.move).toBe('respondShootPass');
    const next = step(shot.state, target!, move, []);
    if (layer > 1) expect(next.G.players[target!]!.currentLayer).toBe(layer - 1);
  });
  it.each([
    [
      [unlock, shoot, 'action_creation', 'action_graft'],
      'respondTerroristDiscard',
      ['action_graft'],
    ],
    [[shoot, 'action_creation', 'action_graft'], 'respondTerroristAccept', []],
    [[unlock, shoot, 'action_creation', transit], 'respondTerroristAccept', []],
  ] as const)('狂热按手牌张数与代价决定是否弃牌 %j', (hand, move, args) => {
    const s = actionScene({
      actor: 0,
      seats: { t0: { layer: 2, hand: [shoot] }, t1: { layer: 2, hand: [...hand] } },
    });
    const [shooter, target] = seatIds(s.G).thieves;
    s.G.players[shooter!]!.characterId = 'thief_terrorist';
    s.G.players[target!]!.characterId = 'thief_pointman';
    const shot = applyMove(game, s, {
      move: 'playShoot',
      playerID: shooter!,
      args: [target, shoot],
    });
    if (!shot.ok) throw new Error(shot.reason);
    step(shot.state, target!, move, [...args]);
  });
  it('处女优先复活同阵营、补手牌；手满时去已知秘密，无需移动时放弃', () => {
    const s = actionScene({
      actor: 'master',
      seats: { t0: { layer: 2, hand: [] }, t1: { layer: 3, limbo: true, hand: [] } },
    });
    const {
      master,
      thieves: [virgo, ally],
    } = seatIds(s.G);
    s.G.players[virgo!]!.characterId = 'thief_virgo';
    s.G.pendingVirgoChoice = { virgoID: virgo!, shooterID: master, triggerRoll: 6 };
    expect(nextAutoAction(s, { humanPlayerIDs: [] })?.args).toEqual(['skip']);
    const revived = step(s, virgo!, 'respondVirgoPerfect', ['revive', { targetID: ally }]);
    expect(revived.G.players[ally!]!.isAlive).toBe(true);
    revived.G.pendingVirgoChoice = s.G.pendingVirgoChoice;
    step(revived, virgo!, 'respondVirgoPerfect', ['draw_two']);
    revived.G.players[virgo!]!.hand = Array(5).fill(shoot);
    revived.G.peekedVaultsByPlayer[virgo!] = { 4: 'secret' };
    const moved = step(revived, virgo!, 'respondVirgoPerfect', ['teleport', { layer: 4 }]);
    moved.G.pendingVirgoChoice = s.G.pendingVirgoChoice;
    step(moved, virgo!, 'respondVirgoPerfect', ['skip']);
  });
});
