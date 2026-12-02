// 行动权表：回答「某个玩家此刻能不能发某个 move」
//
// 对局里大多数时候只有回合主人在行动，但打出【嫁接】【解封】、被 SHOOT 命中等情形下，
// 需要由别的玩家（被选中的目标、响应者、梦主……）来结算。这里把「谁 + 哪些 move」
// 集中成一张数据表，供引擎守卫与对局运行器共同判定，避免各处各写一套。
//
// 本模块只回答「谁能发」；move 发出之后的阶段、手牌等检查仍由各 move 自己负责。
// 对照：docs/manual/04-action-cards.md 嫁接、万有引力、解封；docs/manual/05-dream-thieves.md 白羊、天秤、处女

import type { SetupState } from '../setup.js';

/** 一条「正在等谁做什么」 */
export interface Awaiting {
  /** 触发它的待结算字段 */
  field: keyof SetupState;
  /** 可以行动的玩家 */
  actors: readonly string[];
  /** 这些玩家此刻可以发的 move */
  moves: readonly string[];
  /** 是否挡住其他所有行动 */
  blocking: boolean;
}

export type ActionDenial =
  | 'unknown_player'
  | 'awaiting_other'
  | 'not_turn_owner'
  | 'nothing_to_settle';

/** 表里的一行：待结算字段 → 此刻谁可以行动（不适用时返回 null）+ 可发的 move */
interface RightsRule {
  field: keyof SetupState;
  blocking: boolean;
  moves: readonly string[];
  actors: (G: SetupState) => readonly string[] | null;
}

/**
 * 非回合主人在没有待结算时可以发的 move：
 *   空间女王·造物（任意玩家的弃牌阶段，阶段由 move 自己检查）
 * 雅典娜·急智不在其中：它只在别人对她使用行动牌时作为应答出现（pendingAthenaWit）。
 * 对照：docs/manual/05-dream-thieves.md 空间女王、雅典娜
 */
export const OFF_TURN_MOVES: readonly string[] = ['useSpaceQueenStashTop'];

const RIGHTS_RULES: readonly RightsRule[] = [
  {
    field: 'pendingGraft',
    blocking: true,
    moves: ['resolveGraft'],
    actors: (G) => (G.pendingGraft ? [G.pendingGraft.playerID] : null),
  },
  {
    field: 'pendingGravity',
    blocking: true,
    moves: ['resolveGravityPick'],
    actors: ({ pendingGravity: pg }) =>
      pg ? [pg.pickOrder[pg.pickCursor % pg.pickOrder.length]!] : null,
  },
  {
    field: 'pendingNightmareUnlock',
    blocking: true,
    moves: ['respondNightmareUnlock'],
    actors: (G) => (G.pendingNightmareUnlock ? [G.pendingNightmareUnlock.playerID] : null),
  },
  {
    field: 'pendingNightmareParams',
    blocking: true,
    moves: ['resolveNightmareParams'],
    actors: (G) => (G.pendingNightmareParams ? [G.dreamMasterID] : null),
  },
  {
    field: 'pendingKillHandover',
    blocking: true,
    moves: ['respondKillHandover'],
    actors: (G) => (G.pendingKillHandover ? [G.pendingKillHandover.victimID] : null),
  },
  {
    field: 'pendingShootSkillChoice',
    blocking: true,
    moves: ['respondShootSkillChoice'],
    actors: (G) => (G.pendingShootSkillChoice ? [G.pendingShootSkillChoice.shooterID] : null),
  },
  {
    field: 'pendingChessTranspose',
    blocking: true,
    moves: ['respondChessTranspose'],
    actors: (G) =>
      G.pendingChessTranspose ? [G.pendingChessTranspose.chooserID ?? G.dreamMasterID] : null,
  },
  {
    field: 'pendingShootMove',
    blocking: true,
    moves: ['resolveShootMove'],
    actors: (G) => (G.pendingShootMove ? [G.pendingShootMove.shooterID] : null),
  },
  {
    field: 'pendingSudgerRolls',
    blocking: true,
    moves: ['resolveSudgerPick'],
    actors: (G) => (G.pendingSudgerRolls ? [G.currentPlayerID] : null),
  },
  {
    // 天秤·平衡：目标先分牌
    field: 'pendingLibra',
    blocking: true,
    moves: ['resolveLibraSplit'],
    actors: (G) =>
      G.pendingLibra && !G.pendingLibra.split ? [G.pendingLibra.targetPlayerID] : null,
  },
  {
    // 天秤·平衡：分牌后由发动者选一份
    field: 'pendingLibra',
    blocking: true,
    moves: ['resolveLibraPick'],
    actors: (G) => (G.pendingLibra?.split ? [G.pendingLibra.bonderPlayerID] : null),
  },
  {
    // 还没响应的响应者；最后一个人放弃时引擎自己结算
    field: 'pendingResponseWindow',
    blocking: true,
    moves: ['passResponse', 'respondCancelUnlock'],
    actors: (G) => {
      const w = G.pendingResponseWindow;
      return w && !G.pendingSaturnDecree
        ? w.responders.filter((id) => !w.responded.includes(id))
        : null;
    },
  },
  {
    // 解封与响应窗口成对出现；有窗口时谁都不能直接发 resolveUnlock
    field: 'pendingUnlock',
    blocking: true,
    moves: ['resolveUnlock'],
    actors: (G) =>
      G.pendingUnlock && !G.pendingResponseWindow ? [G.pendingUnlock.playerID] : null,
  },
  {
    field: 'pendingPeekDecision',
    blocking: true,
    moves: ['masterPeekBribeDecision'],
    actors: (G) => (G.pendingPeekDecision ? [G.dreamMasterID] : null),
  },
  {
    // 金币金库打开：梦主三选一（派贿赂 / 发动梦魇 / 弃梦魇），回合主人与其他人都等着
    field: 'pendingVaultDecision',
    blocking: true,
    moves: ['masterVaultDecision'],
    actors: (G) => (G.pendingVaultDecision ? [G.dreamMasterID] : null),
  },
  {
    field: 'peekReveal',
    blocking: true,
    moves: ['peekerAcknowledge'],
    actors: (G) => (G.peekReveal ? [G.peekReveal.peekerID] : null),
  },
  {
    field: 'pendingVirgoChoice',
    blocking: true,
    moves: ['respondVirgoPerfect'],
    actors: (G) => (G.pendingVirgoChoice ? [G.pendingVirgoChoice.virgoID] : null),
  },
  {
    field: 'pendingShootResponse',
    blocking: true,
    moves: [
      'respondShootEvade',
      'respondShootPass',
      'respondTerroristDiscard',
      'respondTerroristAccept',
    ],
    actors: (G) => (G.pendingShootResponse ? [G.pendingShootResponse.targetPlayerID] : null),
  },
  {
    // 黑洞·吞噬：名单里还没交牌的每个人都可以交，不限先后
    field: 'pendingBlackHoleLevy',
    blocking: true,
    moves: ['respondBlackHoleLevy'],
    actors: (G) => (G.pendingBlackHoleLevy ? G.pendingBlackHoleLevy.waiting : null),
  },
  {
    // 雅典娜·急智：行动牌打在雅典娜身上、结算之前，由雅典娜选牌或放弃
    field: 'pendingAthenaWit',
    blocking: true,
    moves: ['respondAthenaWit'],
    actors: (G) => (G.pendingAthenaWit ? [G.pendingAthenaWit.athenaID] : null),
  },
  {
    // 土星·律令：行动牌打出后、结算之前，由梦主弃同名牌抵消或放过
    field: 'pendingSaturnDecree',
    blocking: true,
    moves: ['respondSaturnDecree'],
    actors: (G) => (G.pendingSaturnDecree ? [G.pendingSaturnDecree.masterID] : null),
  },
  {
    // 达尔文·淘汰：只有达尔文本人选放回的牌
    field: 'pendingDarwinReturn',
    blocking: true,
    moves: ['respondDarwinReturn'],
    actors: (G) => (G.pendingDarwinReturn ? [G.pendingDarwinReturn.playerID] : null),
  },
  {
    // 掷骰闸门：被点名还没掷的人各自报到，不限先后
    field: 'pendingDiceRoll',
    blocking: true,
    moves: ['rollDice'],
    actors: (G) =>
      G.pendingDiceRoll
        ? G.pendingDiceRoll.rollers.filter((id) => !G.pendingDiceRoll!.rolled.includes(id))
        : null,
  },
  {
    // 白羊·星尘：白羊在别人的回合也能发动 / 放弃，但不挡住回合主人
    field: 'pendingAriesChoice',
    blocking: false,
    moves: ['playAriesStardustActivate', 'playAriesStardustDiscard'],
    actors: (G) => (G.pendingAriesChoice ? [G.pendingAriesChoice.ariesID] : null),
  },
];

/** 「仅限待结算时」的 move：没有对应的待结算，任何人发它们都应被拒绝 */
export const RESTRICTED_MOVES: ReadonlySet<string> = new Set(
  RIGHTS_RULES.flatMap((rule) => rule.moves),
);

/** 会挡住其他所有行动的待结算字段（由表里 blocking 为真的行派生，去重） */
export const BLOCKING_FIELDS: readonly (keyof SetupState)[] = [
  ...new Set(RIGHTS_RULES.filter((rule) => rule.blocking).map((rule) => rule.field)),
];

/** 当前所有的等待事项；没有待结算时返回空数组 */
export function listAwaiting(G: SetupState): Awaiting[] {
  const result: Awaiting[] = [];
  for (const rule of RIGHTS_RULES) {
    // docs/manual/03-game-flow.md 死亡：受害者交牌结束才处理这次击杀引发的技能。
    if (G.pendingKillHandover && rule.field !== 'pendingKillHandover') continue;
    const actors = rule.actors(G);
    if (actors === null) continue;
    result.push({ field: rule.field, actors, moves: rule.moves, blocking: rule.blocking });
  }
  return result;
}

/** playerID 此刻能不能发 move。可以返回 null，否则返回拒绝的原因 */
export function denyAction(G: SetupState, playerID: string, move: string): ActionDenial | null {
  if (!G.playerOrder.includes(playerID)) return 'unknown_player';

  const awaiting = listAwaiting(G);
  const matches = (entry: Awaiting): boolean =>
    entry.actors.includes(playerID) && entry.moves.includes(move);

  // 有阻塞型待结算：只有匹配其中任意一条的「谁 + move」才放行
  if (awaiting.some((entry) => entry.blocking)) {
    return awaiting.some((entry) => entry.blocking && matches(entry)) ? null : 'awaiting_other';
  }

  // 不阻塞的待结算（白羊）：对应的人可以发它的 move
  if (awaiting.some(matches)) return null;

  if (playerID !== G.currentPlayerID) {
    return OFF_TURN_MOVES.includes(move) ? null : 'not_turn_owner';
  }
  return RESTRICTED_MOVES.has(move) ? 'nothing_to_settle' : null;
}
