// 对局阶段 move 的参数形状表
//
// move 的参数来自客户端，TypeScript 的类型标注不构成任何保证。这里为每个对局阶段的 move
// 登记「第 N 个参数应当是什么」，由包装层（settleGate.ts）在进入 move 之前统一校验：
// 类型不对或取值越界的一律按非法 move 处理，状态原样不动。
//
// 判断「类型与取值范围」与玩家目标是否免疫：玩家 id 必须是对局里的玩家，牌 id 必须是字符串，层号必须是 0-4 的整数……
// 规则层面的合法性（这张牌能不能打、目标合不合法）仍由各 move 自己判断。
// 多出的参数不参与校验，move 本体也不会读它们，直接忽略。
// 没有在表里登记的 move 视同没有参数；表与 move 名单的对应关系由测试保证。

import { isMazeTargetImmune } from './maze.js';
import type { SetupState } from '../setup.js';

/** 单个参数的校验：值、当前对局状态、整组参数（条件型参数要看前面的参数） */
type ArgCheck = (value: unknown, G: SetupState, args: readonly unknown[]) => boolean;

/** id 类字符串的长度上限，远大于任何真实的牌 id / 玩家 id */
const MAX_ID_LENGTH = 64;
/** 牌数组的长度上限，远大于任何真实的手牌 / 牌库规模 */
const MAX_CARD_LIST = 200;
const LAYER_MAX = 4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const player = (v: unknown, G: SetupState): v is string =>
  typeof v === 'string' && G.playerOrder.includes(v);

// 行动牌和角色技能指定的玩家必须能受到影响。梦魇参数仍使用普通 player。
const targetPlayer: ArgCheck = (v, G) => player(v, G) && !isMazeTargetImmune(G, v);

function isId(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_ID_LENGTH;
}

const card: ArgCheck = (v) => isId(v);

const layer: ArgCheck = (v) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= LAYER_MAX;

/** 张数：非负整数（上限只是防止畸形输入，真正的上限由 move 按局面判断） */
const count: ArgCheck = (v) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_CARD_LIST;

const bool: ArgCheck = (v) => typeof v === 'boolean';

const cardList: ArgCheck = (v) => Array.isArray(v) && v.length <= MAX_CARD_LIST && v.every(isId);

const listOfPlayers =
  (check: ArgCheck): ArgCheck =>
  (v, G, args) =>
    Array.isArray(v) && v.length <= G.playerOrder.length && v.every((item) => check(item, G, args));
const playerList = listOfPlayers(player);
const targetList = listOfPlayers(targetPlayer);

const oneOf =
  (...allowed: readonly (string | number)[]): ArgCheck =>
  (v) =>
    (typeof v === 'string' || typeof v === 'number') && allowed.includes(v);

/** 可省略的参数：没传或经 JSON 变成 null 都算省略 */
const optional =
  (check: ArgCheck): ArgCheck =>
  (v, G, args) =>
    v === undefined || v === null || check(v, G, args);

/** 可以是 null 的参数 */
const nullable =
  (check: ArgCheck): ArgCheck =>
  (v, G, args) =>
    v === null || check(v, G, args);

/** 下标：整数，且落在某个数组的长度之内 */
const indexOf =
  (length: (G: SetupState) => number): ArgCheck =>
  (v, G) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < length(G);

/** 对象：每个值都满足 item，键必须是对局里的玩家 */
const recordByTarget =
  (item: ArgCheck): ArgCheck =>
  (v, G, args) =>
    isRecord(v) &&
    Object.keys(v).length <= G.playerOrder.length &&
    Object.entries(v).every(([key, value]) => targetPlayer(key, G, args) && item(value, G, args));

/** 梦魇效果的附加参数：只认已知的键，其余键不会被读取 */
const nightmareParams: ArgCheck = optional(
  (v, G, args) =>
    isRecord(v) &&
    optional(layer)(v.targetLayer, G, args) &&
    optional(oneOf('restore', 'add'))(v.action, G, args) &&
    optional(playerList)(v.bribedTargets, G, args),
);

/** 金库三选一的附加参数：梦魇效果的参数，外加皇城·重金指定贿赂牌用的 poolIndex */
const vaultDecisionParams: ArgCheck = optional(
  (v, G, args) =>
    isRecord(v) &&
    nightmareParams(v, G, args) &&
    optional(indexOf((state) => state.bribePool.length))(v.poolIndex, G, args),
);

const virgoParams: ArgCheck = optional(
  (v, G, args) =>
    isRecord(v) && optional(targetPlayer)(v.targetID, G, args) && optional(layer)(v.layer, G, args),
);

const shootExtras = [optional(card), optional(bool)] as const;

/** move 名 → 各参数的校验，顺序与 move 的形参一致 */
export const MOVE_ARG_SPECS: Readonly<Record<string, readonly ArgCheck[]>> = {
  // 无参数
  skipDraw: [],
  playJokerGamble: [],
  playBlackHoleLevy: [],
  endActionPhase: [],
  resolveUnlock: [],
  respondCancelUnlock: [],
  passResponse: [],
  peekerAcknowledge: [],
  playGeminiSync: [],
  playGeminiChoice: [],
  playAriesStardustDiscard: [],
  respondShootEvade: [],
  respondShootPass: [],
  respondTerroristAccept: [],
  playShadeFollow: [],
  skipDiscard: [],

  // 玩家 / 牌 / 层
  doDraw: [optional(count)],
  playBlackSwanTour: [recordByTarget(cardList)],
  respondBlackHoleLevy: [card],
  rollDice: [],
  useBlackHoleAbsorb: [layer],
  useImperialCityWorldShoot: [targetPlayer],
  playRevive: [nullable(targetPlayer), cardList],
  useVenusMirrorWorld: [targetPlayer, cardList],
  playShoot: [targetPlayer, card, ...shootExtras],
  playShootSudger: [targetPlayer, card, optional(card)],
  resolveSudgerPick: [oneOf('A', 'B')],
  playNightmareUnlock: [card, layer],
  masterDiscardNightmare: [layer],
  masterActivateNightmare: [layer, nightmareParams],
  playShift: [card, targetPlayer],
  playShootDreamTransit: [
    card,
    oneOf('shoot', 'transit'),
    (v, G, args) => (args[1] === 'shoot' ? targetPlayer(v, G, args) : layer(v, G, args)),
    optional(card),
  ],
  playShootAssassin: [targetPlayer, card, optional(card)],
  playShootDrill: [targetPlayer, card, optional(card)],
  playShootBurst: [targetPlayer, card, optional(card)],
  resolveShootMove: [layer],
  playGreenRayArrest: [card, optional(targetPlayer), optional(layer)],
  dreamMasterMove: [layer],
  playUnlock: [card],
  playHaleyImpact: [targetPlayer],
  playDreamTransit: [card, layer],
  playKick: [card, targetPlayer],
  playTelekinesis: [card, targetPlayer],
  playPeek: [card, layer],
  masterPeekBribeDecision: [bool, optional(indexOf((G) => G.bribePool.length))],
  masterVaultDecision: [oneOf('bribe', 'nightmare', 'discard'), vaultDecisionParams],
  playPeekMaster: [card, targetPlayer],
  playSecretPassageTeleport: [targetPlayer, card],
  useVenusDouble: [cardList],
  useUranusPower: [targetPlayer, layer],
  usePlutoBurning: [card],
  useFortressColdness: [targetPlayer],
  useMarsKill: [layer, nightmareParams],
  useSaturnFreeMove: [layer],
  useSagittariusHeartLock: [layer, oneOf(-1, 1)],
  useMarsBattlefield: [card, card, card],
  respondChessTranspose: [optional(layer), optional(layer)],
  respondNightmareUnlock: [oneOf('activate', 'discard'), nightmareParams],
  resolveNightmareParams: [(v, G, args) => isRecord(v) && nightmareParams(v, G, args)],
  respondKillHandover: [cardList],
  respondShootSkillChoice: [bool],
  playGraft: [card],
  resolveGraft: [cardList],
  playGravity: [card, targetList],
  resolveGravityPick: [card],
  playResonance: [card, targetPlayer],
  playTimeStorm: [card],
  playCreation: [card],
  playLunaEclipse: [cardList, targetPlayer],
  playLunaFullMoon: [cardList, targetList],
  playPiscesBlessing: [nullable(targetPlayer)],
  playAriesStardustActivate: [nightmareParams],
  respondTerroristDiscard: [card],
  respondVirgoPerfect: [oneOf('revive', 'draw_two', 'teleport', 'skip'), virgoParams],
  playGaiaShift: [oneOf(-1, 1)],
  playDarwinEvolution: [],
  respondDarwinReturn: [cardList],
  respondAthenaWit: [nullable(card)],
  respondSaturnDecree: [nullable(card)],
  playForgerExchangeSingle: [targetPlayer, card],
  playLibraBalance: [targetPlayer],
  resolveLibraSplit: [cardList, cardList],
  resolveLibraPick: [oneOf('pile1', 'pile2')],
  playArchitectMaze: [card, targetPlayer],
  playApolloWorship: [targetPlayer],
  playMartyrSacrifice: [oneOf('increase', 'decrease')],
  playAthenaAwe: [cardList, targetPlayer],
  playChemistRefine: [card],
  playAquariusCoherence: [card],
  playChemistInject: [targetPlayer, layer],
  playLordOfWarBlackMarket: [cardList, card],
  playPaprikSalvation: [card, targetPlayer],
  playTouristAssist: [targetPlayer],
  doDiscard: [cardList],
  useSpaceQueenStashTop: [card],
};

/** 参数是否满足该 move 登记的形状；没登记的 move 视同没有参数 */
export function checkMoveArgs(G: SetupState, move: string, args: readonly unknown[]): boolean {
  if (!Object.hasOwn(MOVE_ARG_SPECS, move)) return true;
  const specs = MOVE_ARG_SPECS[move]!;
  return specs.every((check, i) => check(args[i], G, args));
}
