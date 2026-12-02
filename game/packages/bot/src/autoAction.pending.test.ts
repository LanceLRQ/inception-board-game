// 自动行动判定 · 黑洞·吞噬 / 达尔文·淘汰 / 雅典娜·急智 / 土星·律令 / 掷骰闸门 的待应答状态
// 状态在真实对局建出的局面上改写；Bot 座位以应答者本人的名义代答，真人座位等真人，代答的 move 必须被引擎接受。

import { describe, it, expect } from 'vitest';
import { InceptionCityGame } from '@icgame/game-engine';
import type { SetupState } from '@icgame/game-engine/setup';
import { applyMove, createMatch, type GameDef, type MatchState } from '@icgame/game-engine/runner';
import { nextAutoAction } from './autoAction.js';

const game: GameDef<SetupState> = InceptionCityGame;
type State = MatchState<SetupState>;

const KICK = 'action_kick';
const SHOOT = 'action_shoot';
const UNLOCK = 'action_unlock';
const PEEK = 'action_dream_peek';
const GRAFT = 'action_graft';
const NO_HUMAN = { humanPlayerIDs: [] as string[] };

function must(state: State, request: { playerID: string; move: string; args: unknown[] }): State {
  const res = applyMove(game, state, request);
  if (!res.ok) throw new Error(`${request.move} 被拒绝：${res.reason}`);
  return res.state;
}

/** 推进到某个盗梦者（不是梦主）当回合主人的抽牌阶段，全员在第 1 层 */
function thiefTurn(seed: string): State {
  const created = createMatch(game, { numPlayers: 5, setupData: { rngSeed: seed }, seed });
  let s = must(created, { playerID: created.ctx.currentPlayer, move: 'completeSetup', args: [] });
  for (let i = 0; i < 80; i++) {
    if (s.ctx.currentPlayer !== s.G.dreamMasterID && s.G.turnPhase === 'draw') {
      if (s.G.playerOrder.every((id) => s.G.players[id]!.currentLayer === 1)) return s;
    }
    const action = nextAutoAction(s, NO_HUMAN);
    if (!action) break;
    s = must(s, action);
  }
  throw new Error('没有推进到盗梦者的抽牌阶段');
}

function patchPlayers(
  state: State,
  patches: Record<string, Partial<SetupState['players'][string]>>,
  rest: Partial<SetupState> = {},
): State {
  const players = { ...state.G.players };
  for (const [id, patch] of Object.entries(patches)) players[id] = { ...players[id]!, ...patch };
  return { ...state, G: { ...state.G, ...rest, players } };
}

describe('自动行动 · 黑洞·吞噬', () => {
  function levyState() {
    const base = thiefTurn('auto-levy');
    const owner = base.ctx.currentPlayer;
    const others = base.G.playerOrder.filter((id) => id !== owner);
    const patches: Record<string, Partial<SetupState['players'][string]>> = {
      [owner]: { characterId: 'thief_black_hole' as never, hand: [UNLOCK as never] },
    };
    others.forEach((id, i) => {
      patches[id] = { hand: (i === others.length - 1 ? [] : [KICK, SHOOT]) as never };
    });
    const s = must(patchPlayers(base, patches), {
      playerID: owner,
      move: 'playBlackHoleLevy',
      args: [],
    });
    return { s, owner, others };
  }

  it('全员 Bot：按名单里第一个人的名义代交手牌第 1 张，反复执行直到交齐，抽牌阶段结束', () => {
    const { s: start, owner, others } = levyState();
    let s = start;
    const waiting = [...s.G.pendingBlackHoleLevy!.waiting];
    expect(waiting).toEqual(others.slice(0, -1));
    const first = nextAutoAction(s, NO_HUMAN)!;
    expect(first).toMatchObject({
      playerID: waiting[0],
      move: 'respondBlackHoleLevy',
      args: [KICK],
    });
    for (let i = 0; i < waiting.length; i++) s = must(s, nextAutoAction(s, NO_HUMAN)!);
    expect(s.G.pendingBlackHoleLevy ?? null).toBeNull();
    expect(s.G.turnPhase).toBe('action');
    expect(s.G.players[owner]!.hand.length).toBe(1 + waiting.length);
  });

  it('名单里有真人：先替 Bot 交，只剩真人时等待', () => {
    const { s } = levyState();
    const [human, bot] = s.G.pendingBlackHoleLevy!.waiting as [string, string];
    const opts = { humanPlayerIDs: [human] };
    const next = nextAutoAction(s, opts)!;
    expect(next.playerID).not.toBe(human);
    expect(next.playerID).toBe(bot);
    let cursor = s;
    while (
      cursor.G.pendingBlackHoleLevy &&
      cursor.G.pendingBlackHoleLevy.waiting.some((id) => id !== human)
    ) {
      cursor = must(cursor, nextAutoAction(cursor, opts)!);
    }
    expect(cursor.G.pendingBlackHoleLevy!.waiting).toEqual([human]);
    expect(nextAutoAction(cursor, opts)).toBeNull();
  });

  it('超时代答（全员视为自动）：真人也被代交', () => {
    const { s } = levyState();
    const [human] = s.G.pendingBlackHoleLevy!.waiting as [string];
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action.playerID).toBe(human);
    expect(applyMove(game, s, action).ok).toBe(true);
  });
});

describe('自动行动 · 达尔文·淘汰', () => {
  function darwinState() {
    const base = thiefTurn('auto-darwin');
    const owner = base.ctx.currentPlayer;
    let s = patchPlayers(base, {
      [owner]: { characterId: 'thief_darwin' as never, hand: [KICK, SHOOT, UNLOCK] as never },
    });
    s = must(s, { playerID: owner, move: 'doDraw', args: [] });
    s = {
      ...s,
      G: { ...s.G, deck: { ...s.G.deck, cards: [GRAFT, PEEK, ...s.G.deck.cards] as never } },
    };
    s = must(s, { playerID: owner, move: 'playDarwinEvolution', args: [] });
    return { s, owner };
  }

  it('达尔文是 Bot / 超时：以达尔文本人的名义选手牌前 2 张放回，引擎接受', () => {
    const { s, owner } = darwinState();
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: owner, move: 'respondDarwinReturn' });
    expect(action.args).toEqual([s.G.players[owner]!.hand.slice(0, 2)]);
    const next = must(s, action);
    expect(next.G.pendingDarwinReturn ?? null).toBeNull();
  });

  it('达尔文是真人：等他选，返回 null', () => {
    const { s, owner } = darwinState();
    expect(nextAutoAction(s, { humanPlayerIDs: [owner] })).toBeNull();
  });
});

describe('自动行动 · 雅典娜·急智', () => {
  function witState() {
    const base = thiefTurn('auto-wit');
    const owner = base.ctx.currentPlayer;
    const athena = base.G.playerOrder.find((id) => id !== owner && id !== base.G.dreamMasterID)!;
    let s = patchPlayers(base, {
      [owner]: { hand: [KICK] as never },
      [athena]: { characterId: 'thief_athena' as never, hand: [] },
    });
    s = must(s, { playerID: owner, move: 'doDraw', args: [] });
    s = { ...s, G: { ...s.G, deck: { ...s.G.deck, discardPile: [GRAFT, PEEK] as never } } };
    s = must(s, { playerID: owner, move: 'playKick', args: [KICK, athena] });
    return { s, owner, athena };
  }

  it('雅典娜是 Bot / 超时：以她本人的名义放弃，引擎接受并继续结算那张牌', () => {
    const { s, athena } = witState();
    expect(s.G.pendingAthenaWit).toMatchObject({ athenaID: athena });
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: athena, move: 'respondAthenaWit', args: [null] });
    const next = must(s, action);
    expect(next.G.pendingAthenaWit ?? null).toBeNull();
    expect(next.G.deck.discardPile).toContain(KICK);
  });

  it('策略雅典娜从弃牌堆选高价值牌，结算后拿到手中', () => {
    const { s, athena } = witState();
    s.G.deck.discardPile = [GRAFT, SHOOT, UNLOCK];
    const action = nextAutoAction(s, { humanPlayerIDs: [], policySeatIDs: [athena] })!;
    expect(action).toMatchObject({ playerID: athena, move: 'respondAthenaWit', args: [UNLOCK] });
    expect(must(s, action).G.players[athena]!.hand).toContain(UNLOCK);
  });

  it('雅典娜是真人：等她选，返回 null；出牌者是真人、雅典娜是 Bot 时 Bot 代答', () => {
    const { s, owner, athena } = witState();
    expect(nextAutoAction(s, { humanPlayerIDs: [athena] })).toBeNull();
    expect(nextAutoAction(s, { humanPlayerIDs: [owner] })).toMatchObject({ playerID: athena });
  });
});

describe('自动行动 · 土星·律令', () => {
  /** 梦主是土星、手里有一张 KICK；回合主人打出 KICK，挂起梦主的应答 */
  function decreeState(masterHand: string[] = [KICK]) {
    const base = thiefTurn('auto-decree');
    const owner = base.ctx.currentPlayer;
    const master = base.G.dreamMasterID;
    const target = base.G.playerOrder.find((id) => id !== owner && id !== master)!;
    let s = patchPlayers(base, {
      [owner]: { hand: [KICK] as never },
      [master]: { characterId: 'dm_saturn_territory' as never, hand: masterHand as never },
    });
    s = must(s, { playerID: owner, move: 'doDraw', args: [] });
    s = must(s, { playerID: owner, move: 'playKick', args: [KICK, target] });
    return { s, owner, master };
  }

  it('梦主是 Bot / 超时：缺省放过，以梦主本人的名义发，引擎接受并继续结算那张牌', () => {
    const { s, master } = decreeState();
    expect(s.G.pendingSaturnDecree).toMatchObject({ masterID: master, cardId: KICK });
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: master, move: 'respondSaturnDecree', args: [null] });
    const next = must(s, action);
    expect(next.G.pendingSaturnDecree ?? null).toBeNull();
    expect(next.G.players[master]!.hand).toEqual([KICK]);
    expect(next.G.deck.discardPile).toContain(KICK);
  });

  it('梦主手里没有同名牌时同样放过', () => {
    const { s, master } = decreeState([UNLOCK]);
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: master, move: 'respondSaturnDecree', args: [null] });
    expect(must(s, action).G.pendingSaturnDecree ?? null).toBeNull();
  });

  it('梦主是真人：等他选，返回 null；出牌者是真人、梦主是 Bot 时 Bot 代答', () => {
    const { s, owner, master } = decreeState();
    expect(nextAutoAction(s, { humanPlayerIDs: [master] })).toBeNull();
    expect(nextAutoAction(s, { humanPlayerIDs: [owner] })).toMatchObject({ playerID: master });
  });
});

describe('自动行动 · 掷骰闸门', () => {
  it('本人掷（小丑·赌博）：Bot 以本人的名义掷，掷完抽牌阶段结束', () => {
    const base = thiefTurn('auto-dice-joker');
    const owner = base.ctx.currentPlayer;
    const s = must(patchPlayers(base, { [owner]: { characterId: 'thief_joker' as never } }), {
      playerID: owner,
      move: 'playJokerGamble',
      args: [],
    });
    expect(s.G.pendingDiceRoll?.rollers).toEqual([owner]);
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: owner, move: 'rollDice', args: [] });
    const after = must(s, action);
    expect(after.G.pendingDiceRoll ?? null).toBeNull();
    expect(after.G.turnPhase).toBe('action');
  });

  function spaceFallGate(): { s: State; thieves: string[] } {
    const base = thiefTurn('auto-dice-fall');
    const thieves = base.G.playerOrder.filter((id) => id !== base.G.dreamMasterID);
    const s: State = {
      ...base,
      G: {
        ...base.G,
        pendingDiceRoll: {
          id: 1,
          purpose: 'spaceFall',
          by: null,
          target: null,
          rollers: thieves,
          rolled: [],
          resume: { purpose: 'spaceFall', layer: 1 },
        },
      },
    };
    return { s, thieves };
  }

  it('多人掷：先替 Bot 掷，只剩真人时等待；真人不会被代掷', () => {
    const { s, thieves } = spaceFallGate();
    const human = thieves[1]!;
    const opts = { humanPlayerIDs: [human] };
    let cursor = s;
    for (let i = 0; i < thieves.length - 1; i++) {
      const action = nextAutoAction(cursor, opts)!;
      expect(action.playerID).not.toBe(human);
      expect(action.move).toBe('rollDice');
      cursor = must(cursor, action);
    }
    expect(cursor.G.pendingDiceRoll!.rolled).not.toContain(human);
    expect(nextAutoAction(cursor, opts)).toBeNull();
  });

  it('超时代掷（全员视为自动）：真人也被代掷，掷齐后闸门结算', () => {
    const { s, thieves } = spaceFallGate();
    let cursor = s;
    for (let i = 0; i < thieves.length; i++)
      cursor = must(cursor, nextAutoAction(cursor, NO_HUMAN)!);
    expect(cursor.G.pendingDiceRoll ?? null).toBeNull();
    expect(cursor.G.lastDiceRoll?.purpose).toBe('spaceFall');
  });
});

describe('新应答的座位与自动策略', () => {
  it('万有引力按出牌座位跨过末位轮选，回合主人不能替另一真人挑牌', () => {
    const base = thiefTurn('gravity-human-seats');
    const order = base.G.playerOrder;
    const actor = order[order.length - 2]!;
    const last = order.at(-1)!;
    const first = order[0]!;
    const chess = patchPlayers(base, { [base.G.dreamMasterID]: { characterId: 'dm_chess' } });
    let s = patchPlayers(chess, {
      [actor]: { hand: ['action_gravity'] },
      [last]: { hand: [KICK, UNLOCK] },
      [first]: { hand: [SHOOT] },
    });
    s = {
      ...s,
      ctx: { ...s.ctx, currentPlayer: actor, playOrderPos: order.indexOf(actor) },
      G: { ...s.G, currentPlayerID: actor, turnPhase: 'action' },
    };
    s = must(s, { playerID: actor, move: 'playGravity', args: ['action_gravity', [first, last]] });
    expect(s.G.pendingGravity?.pickOrder).toEqual([actor, last, first]);
    const seats = { humanPlayerIDs: [actor, first] };
    expect(nextAutoAction(s, seats)).toBeNull();
    s = must(s, { playerID: actor, move: 'resolveGravityPick', args: [KICK] });
    expect(
      applyMove(game, s, { playerID: actor, move: 'resolveGravityPick', args: [UNLOCK] }).ok,
    ).toBe(false);
    const bot = nextAutoAction(s, seats)!;
    expect(bot).toMatchObject({ playerID: last, args: [UNLOCK] });
    s = must(s, bot);
    expect(nextAutoAction(s, seats)).toBeNull();
    s = must(s, { playerID: first, move: 'resolveGravityPick', args: [SHOOT] });
    expect(s.G.pendingGravity).toBeNull();
  });

  it('交牌 Bot 保留解封并可交两张同名牌，真人的选择不会被代答', () => {
    const base = thiefTurn('handover-cost');
    const [victimID, killerID] = base.G.playerOrder;
    const s = patchPlayers(base, { [victimID!]: { hand: [UNLOCK, KICK, KICK] } });
    s.G = { ...s.G, pendingKillHandover: { victimID: victimID!, killerID: killerID!, count: 2 } };
    expect(nextAutoAction(s, { humanPlayerIDs: [victimID!] })).toBeNull();
    const action = nextAutoAction(s, NO_HUMAN)!;
    expect(action).toMatchObject({ playerID: victimID, args: [[KICK, KICK]] });
    expect(must(s, action).G.players[victimID!]!.hand).toEqual([UNLOCK]);
  });

  it('棋局 Bot 只在将开秘密库时换入金币库', () => {
    const s = thiefTurn('transpose-policy');
    const [secret, coin] = ['secret', 'coin'].map(
      (kind) => s.G.vaults.find((v) => v.contentType === kind)!,
    );
    s.G = {
      ...s.G,
      pendingChessTranspose: {
        layer: secret!.layer,
        openerID: s.ctx.currentPlayer,
        fromUnlock: true,
      },
    };
    expect(nextAutoAction(s, { humanPlayerIDs: [s.G.dreamMasterID] })).toBeNull();
    expect(nextAutoAction(s, NO_HUMAN)).toMatchObject({
      playerID: s.G.dreamMasterID,
      move: 'respondChessTranspose',
      args: [secret!.layer, coin!.layer],
    });
    s.G.pendingChessTranspose = { ...s.G.pendingChessTranspose!, layer: coin!.layer };
    expect(nextAutoAction(s, NO_HUMAN)?.args).toEqual([]);
  });
});

it.each([
  ['soulSculptor', 1, 1, false],
  ['soulSculptor', 4, 1, true],
  ['soulSculptor', 4, 5, false],
  ['taurus', 3, 2, true],
] as const)('射手 %s 目标骰 %i、手牌 %i，Bot 发动=%s', (kind, roll, count, activate) => {
  const base = thiefTurn('shoot-choice-policy');
  const shooterID = base.ctx.currentPlayer;
  const targetPlayerID = base.G.playerOrder.find((id) => id !== shooterID)!;
  const s = patchPlayers(
    base,
    { [targetPlayerID]: { hand: Array<string>(count).fill(KICK) } },
    {
      pendingShootSkillChoice: {
        kind,
        shooterID,
        targetPlayerID,
        roll,
        resume: {
          purpose: 'shoot',
          shooterID,
          targetPlayerID,
          deathFaces: [1],
          cardId: SHOOT,
          opts: {
            sameLayerRequired: true,
            moveFaces: [2, 3, 4],
            deathFaces: [1],
            extraOnMove: null,
          },
        },
      },
    },
  );
  expect(nextAutoAction(s, { humanPlayerIDs: [shooterID] })).toBeNull();
  expect(nextAutoAction(s, NO_HUMAN)).toMatchObject({ playerID: shooterID, args: [activate] });
});

describe('日冕的 Bot 行动', () => {
  it('律令优先于原响应窗口，按阿波罗的座位抵消响应牌并恢复原窗口', () => {
    const base = thiefTurn('corona-decree');
    const owner = base.ctx.currentPlayer;
    const master = base.G.dreamMasterID;
    const other = base.G.playerOrder.find((id) => id !== owner && id !== master)!;
    let s = patchPlayers(
      base,
      {
        [owner]: { characterId: 'thief_apollo', hand: [UNLOCK, UNLOCK] },
        [master]: { characterId: 'dm_saturn_territory' },
        [other]: { hand: [UNLOCK] },
      },
      { turnPhase: 'action' },
    );
    s = must(s, { playerID: owner, move: 'playUnlock', args: [UNLOCK] });
    s = must(s, { playerID: master, move: 'respondSaturnDecree', args: [null] });
    s = must(s, { playerID: other, move: 'respondCancelUnlock', args: [] });
    expect(nextAutoAction(s, { humanPlayerIDs: [owner] })).toBeNull();
    const action = nextAutoAction(s, { ...NO_HUMAN, policySeatIDs: [owner] })!;
    expect(action).toMatchObject({ playerID: owner, move: 'respondSaturnDecree', args: [UNLOCK] });
    expect(must(s, action).G.pendingResponseWindow?.responded).toContain(other);
  });

  it('易位点名阿波罗，Bot 未知金库内容时合法放过', () => {
    const base = thiefTurn('corona-chess');
    const owner = base.ctx.currentPlayer;
    const master = base.G.dreamMasterID;
    const s = patchPlayers(
      base,
      {
        [owner]: { characterId: 'thief_apollo', hand: [UNLOCK] },
        [master]: { characterId: 'dm_chess' },
      },
      {
        turnPhase: 'action',
        pendingChessTranspose: { layer: 1, openerID: owner, fromUnlock: true, chooserID: owner },
      },
    );
    expect(nextAutoAction(s, { humanPlayerIDs: [owner] })).toBeNull();
    const action = nextAutoAction(s, { humanPlayerIDs: [master], policySeatIDs: [owner] })!;
    expect(action).toMatchObject({ playerID: owner, move: 'respondChessTranspose', args: [] });
    expect(must(s, action).G.pendingChessTranspose).toBeNull();
  });
});
