// SHOOT 的共同结算：层数限制、死亡宣言、双鱼与恐怖分子的应答挂起、骰值修正链、命中后的处理。
// 意念判官·定罪与哈雷·冲击只改掷骰这一步，其余也走这里。

import type { CardID } from '@icgame/shared';
import { type ShootOutcome, resolveShootCustom } from '../dice.js';
import { killPlayer } from '../engine/death.js';
import { isMazeSkillDisabled, isMazeTargetImmune } from '../engine/maze.js';
import { INVALID_MOVE } from '../engine/invalidMove.js';
import {
  SCORPIUS_SKILL_ID,
  applyFortressWorldRoll,
  applyHaleyImpact,
  applyM4CarbineModifier,
  applyMercuryReverse,
  applyScorpiusPoison,
  applySudgerVerdict,
  applySoulSculptorCarve,
  applyTaurusHorn,
  canPiscesEvade,
  canUseSkill,
  isCapricornusRhythmActive,
  isJupiterPeakLayerOK,
  isJupiterPeakWorldActive,
  isShootClassCard,
  isTerroristCrossLayerActive,
  markSkillUsed,
  settleVirgoPerfect,
  shouldJupiterThunderKill,
  hasEffectiveMasterSkill,
} from '../engine/skills.js';
import {
  type PlayerSetup,
  type SetupState,
  type ShootSkillSource,
  isCardlessShootSkill,
} from '../setup.js';
import { discardCard, discardCards, incrementMoveCounter, movePlayerToLayer } from '../stateOps.js';
import type { BGIOCtx, BGIORandom } from './common.js';
import {
  type DiceResume,
  type ShootChoiceResume,
  type ShootDiceResume,
  openDiceGate,
} from './diceGate.js';
import { type ShootExtraOnMove, getShootProfile } from './shootProfiles.js';

/**
 * 死亡宣言卡 → 附加死亡骰面
 * 对照：docs/manual/04-action-cards.md 死亡宣言
 * 展示式使用（不弃掉），每次 SHOOT 最多 1 张
 */
export function deathFaceFromDecree(cardId: CardID | undefined): number | null {
  if (!cardId) return null;
  if (cardId === 'action_death_decree_3') return 3;
  if (cardId === 'action_death_decree_4') return 4;
  if (cardId === 'action_death_decree_5') return 5;
  return null;
}

/** 校验死亡宣言：在手中 + 是合法 decree；合法时返回骰面 */
export function validateDecree(
  G: SetupState,
  shooterID: string,
  decreeId: CardID | undefined,
): number | null | 'INVALID' {
  if (!decreeId) return null; // 无宣言 OK
  const shooter = G.players[shooterID];
  if (!shooter) return 'INVALID';
  const face = deathFaceFromDecree(decreeId);
  if (face === null) return 'INVALID';
  if (!shooter.hand.includes(decreeId)) return 'INVALID';
  return face;
}

// 改写了 SHOOT 结算的角色技能（ShootSkillSource）：只改掷骰这一步，其余与普通 SHOOT 完全相同。
//   - sudger_verdict：意念判官·定罪，目标改掷 2 颗骰、由射手挑 1 颗
//   - haley_impact：哈雷·冲击，没有实体牌，掷骰结果 -2
//   - fortress_coldness：要塞·冷酷，没有实体牌，骰值不另加修正（梦主射手自带 M4 的 -1）
// 对照：docs/manual/05-dream-thieves.md 意念判官 261 行、哈雷 145 行；docs/manual/06-dream-master.md 要塞 121 行

export interface ShootVariantOpts {
  sameLayerRequired: boolean;
  deathFaces: number[];
  moveFaces: number[];
  extraOnMove: ShootExtraOnMove;
  decreeId?: CardID; // 死亡宣言展示（不弃，附加死亡骰面）
  /** 射手·禁足：SHOOT 结果为 move 时阻止目标移动 */
  preventMove?: boolean;
  /**
   * 跳过 Pisces 闪避响应窗口检查。
   * - 默认 false：首次进入 applyShootVariant 时会检查 target 是否为可闪避双鱼
   * - true：respondShootPass move 重入时设置；防止响应窗口循环开启
   */
  skipPiscesCheck?: boolean;
  /**
   * 跳过 Terrorist 狂热响应窗口检查。
   * - true：respondTerroristDiscard/Accept move 重入时设置
   */
  skipTerroristCheck?: boolean;
  /**
   * 恐怖分子·狂热触发后未弃牌的惩罚：D6 后 baseRoll -1
   * 仅在 respondTerroristAccept 重入时设为 true
   */
  terroristPenalty?: boolean;
  /** 本次 SHOOT 由哪个技能改写了掷骰；缺省为普通出牌 */
  skill?: ShootSkillSource;
}

/**
 * SHOOT 类牌的目标层数限制：要求同层的牌打向别的层时是否违规。
 * 摩羯·节奏：手牌数 >= 所在层数字时，SHOOT 类不受层数限制
 * 恐怖分子·远程：被动免除层数限制
 * 木星·巅峰世界观：SHOOT 类可对相邻层使用
 * 对照：docs/manual/04-action-cards.md SHOOT 使用目标
 */
export function violatesShootLayerLimit(
  G: SetupState,
  shooter: PlayerSetup,
  target: PlayerSetup,
  sameLayerRequired: boolean,
): boolean {
  if (!sameLayerRequired || shooter.currentLayer === target.currentLayer) return false;
  const jupiterRelaxed =
    isJupiterPeakWorldActive(G) && isJupiterPeakLayerOK(shooter.currentLayer, target.currentLayer);
  return (
    !jupiterRelaxed &&
    (isMazeSkillDisabled(G, shooter.id) ||
      (!isCapricornusRhythmActive(shooter) && !isTerroristCrossLayerActive(shooter)))
  );
}

/**
 * 金牛·号角适用的牌：普通 SHOOT 与按 SHOOT 结算的 SHOOT·梦境穿梭剂（选「移动」时不会走到结算）。
 * 对照：docs/manual/05-dream-thieves.md 金牛 75 行「你使用【SHOOT】时」
 */
export function isTaurusHornCard(cardId: CardID): boolean {
  return cardId === 'action_shoot' || cardId === 'action_shoot_dream_transit';
}

/** SHOOT 结算中挂起、等待目标应答的状态（双鱼·闪避 / 恐怖分子·狂热） */
export type PendingShootResponse = NonNullable<SetupState['pendingShootResponse']>;

/** 掷骰与修正链的结果：已写入原始骰值的状态、命中结果、最终结算点数 */
export interface ShootRollOutcome {
  state: SetupState;
  result: ShootOutcome;
  /** 本次 SHOOT 的最终结算点数（处女·完美据此判断） */
  settledRoll: number;
}

/**
 * 前置校验：射手 / 目标 / 手里有牌（哈雷·冲击、要塞·冷酷没有牌） / 层数限制 / 死亡宣言。
 * 通过时返回射手、目标，以及附加死亡宣言后的死亡骰面。
 */
function validateShootRequest(
  G: SetupState,
  shooterID: string,
  targetPlayerID: string,
  cardId: CardID | null,
  opts: ShootVariantOpts,
): { shooter: PlayerSetup; target: PlayerSetup; deathFaces: number[] } | typeof INVALID_MOVE {
  const shooter = G.players[shooterID];
  const target = G.players[targetPlayerID];
  if (!shooter || !target) return INVALID_MOVE;
  if (targetPlayerID === shooterID) return INVALID_MOVE;
  if (!target.isAlive || isMazeTargetImmune(G, targetPlayerID)) return INVALID_MOVE;
  // 没有实体牌的 SHOOT 只有哈雷·冲击与要塞·冷酷；其余都要从手里出一张牌
  if ((cardId === null) !== isCardlessShootSkill(opts.skill)) return INVALID_MOVE;
  if (cardId !== null && !shooter.hand.includes(cardId)) return INVALID_MOVE;
  if (violatesShootLayerLimit(G, shooter, target, opts.sameLayerRequired)) return INVALID_MOVE;

  // 死亡宣言校验 + 附加死亡面
  const decreeCheck = validateDecree(G, shooterID, opts.decreeId);
  if (decreeCheck === 'INVALID') return INVALID_MOVE;
  const deathFaces = decreeCheck !== null ? [...opts.deathFaces, decreeCheck] : opts.deathFaces;
  return { shooter, target, deathFaces };
}

/**
 * 掷骰前是否要先挂起一个应答窗口：双鱼·闪避优先，其次恐怖分子·狂热。
 * 已有挂起的窗口、或调用方声明跳过时不再开窗（重入结算时避免循环开窗）。
 * 对照：docs/manual/05-dream-thieves.md 恐怖分子 狂热 247 行
 */
export function pendingResponseKind(
  G: SetupState,
  shooter: PlayerSetup,
  target: PlayerSetup,
  opts: ShootVariantOpts,
): 'pisces' | 'terrorist' | null {
  if (G.pendingShootResponse) return null;
  if (!opts.skipPiscesCheck && !isMazeSkillDisabled(G, target.id) && canPiscesEvade(target))
    return 'pisces';
  // 恐怖分子射手：目标必须弃 1 张牌，否则骰 -1
  if (
    !opts.skipTerroristCheck &&
    !isMazeSkillDisabled(G, shooter.id) &&
    shooter.characterId === 'thief_terrorist' &&
    target.isAlive
  ) {
    return 'terrorist';
  }
  return null;
}

/** 组装待应答状态：只记原始的骰面（不含死亡宣言附加面），重入结算时再校验宣言 */
export function buildPendingShootResponse(
  shooterID: string,
  targetPlayerID: string,
  cardId: CardID | null,
  opts: ShootVariantOpts,
  responseType: 'pisces' | 'terrorist',
): PendingShootResponse {
  return {
    shooterID,
    targetPlayerID,
    cardId,
    sameLayerRequired: opts.sameLayerRequired,
    deathFaces: opts.deathFaces,
    moveFaces: opts.moveFaces,
    extraOnMove: opts.extraOnMove,
    decreeId: opts.decreeId,
    preventMove: opts.preventMove,
    responseType,
    skill: opts.skill,
  };
}

/** 从待应答状态还原 SHOOT 结算选项（应答后重入结算用） */
export function shootOptsFromPending(pending: PendingShootResponse): ShootVariantOpts {
  return {
    sameLayerRequired: pending.sameLayerRequired,
    deathFaces: pending.deathFaces,
    moveFaces: pending.moveFaces,
    extraOnMove: pending.extraOnMove,
    decreeId: pending.decreeId,
    preventMove: pending.preventMove,
    skill: pending.skill,
  };
}

/** 先定目标骰值，再叠加修正。见 docs/manual/03-game-flow.md:49–51、80–81 和 docs/manual/05-dream-thieves.md:125、145。 */
export function rollShootOutcome(
  G: SetupState,
  shooterID: string,
  targetPlayerID: string,
  cardId: CardID | null,
  faces: { deathFaces: number[]; moveFaces: number[] },
  random: BGIORandom,
  modifiers: {
    terroristPenalty?: boolean;
    haleyImpact?: boolean;
    scorpius?: boolean;
    imperial?: boolean;
  } = {},
): ShootRollOutcome {
  const shooter = G.players[shooterID]!;
  const skillEnabled = !isMazeSkillDisabled(G, shooterID);
  const rawD6 = random.D6();
  let roll = modifiers.scorpius ? applyScorpiusPoison(rawD6, random.D6()) : rawD6;
  if (modifiers.haleyImpact) roll = applyHaleyImpact(roll);
  if (modifiers.terroristPenalty) roll = Math.max(1, roll - 1);
  if (modifiers.imperial) roll = Math.max(1, roll - 3);
  // docs/manual/04-action-cards.md 的 SHOOT 判定叠加扩展角色卡面 thief_green_ray.skill_1 的目标骰 -1。
  if (
    skillEnabled &&
    shooter.characterId === 'thief_green_ray' &&
    (cardId !== null || modifiers.imperial)
  ) {
    roll = Math.max(1, roll - 1);
  }
  roll = applyM4CarbineModifier(shooterID === G.dreamMasterID, roll);
  const settledRoll = applyFortressWorldRoll(G, targetPlayerID, roll);
  const result =
    hasEffectiveMasterSkill(G, shooterID, 'dm_jupiter_peak') &&
    shouldJupiterThunderKill('dm_jupiter_peak', shooter.currentLayer, settledRoll)
      ? 'kill'
      : resolveShootCustom(settledRoll, faces.deathFaces, faces.moveFaces);
  return { state: { ...G, lastShootRoll: rawD6 }, result, settledRoll };
}

/**
 * 命中移动：先做附带弃牌，再移层。
 * 返回 awaitingLayerChoice=true 表示已挂起由发动方选层，之后的结算推迟到 resolveShootMove。
 */
function applyShootMove(
  s: SetupState,
  shooterID: string,
  targetPlayerID: string,
  cardId: CardID | null,
  opts: SettleOpts,
): { state: SetupState; awaitingLayerChoice: boolean } {
  let next = s;
  // on-move 副作用：弃目标特定手牌
  if (opts.extraOnMove) {
    const tp = next.players[targetPlayerID]!;
    const dropped = tp.hand.filter((id) =>
      opts.extraOnMove === 'discard_unlocks' ? id === 'action_unlock' : isShootClassCard(id),
    );
    if (dropped.length > 0) {
      next = discardCards(next, targetPlayerID, dropped);
    }
  }
  // 相邻层选择（1<->2, 2<->3, 3<->4；L1/L4 唯一相邻层自动移动；L2/L3 两选一 → 挂起）
  // 规则：docs/manual/04-action-cards.md SHOOT 解析 "由你来选择移动"
  // 射手·禁足：opts.preventMove 令目标不移动
  if (opts.preventMove && !isMazeSkillDisabled(s, shooterID))
    return { state: next, awaitingLayerChoice: false };
  const choices = computeShootMoveChoices(next.players[targetPlayerID]!.currentLayer);
  if (choices.length === 1) {
    // L1→[2] / L4→[3]：唯一相邻层，自动移动 + 继续结算
    return {
      state: movePlayerToLayer(next, targetPlayerID, choices[0]!),
      awaitingLayerChoice: false,
    };
  }
  if (choices.length >= 2) {
    // L2/L3：挂起由发动方选择
    return {
      state: {
        ...next,
        pendingShootMove: {
          shooterID,
          targetPlayerID,
          cardId,
          extraOnMove: opts.extraOnMove,
          choices,
        },
      },
      awaitingLayerChoice: true,
    };
  }
  // choices.length === 0（理论不会发生，因为 layer 必在 1..4）：兜底不移动
  return { state: next, awaitingLayerChoice: false };
}

/** 结果落地需要的选项：命中「移动」时的附带弃牌与射手·禁足 */
type SettleOpts = Pick<ShootVariantOpts, 'extraOnMove' | 'preventMove'>;

/**
 * 结果落地：弃牌、水星·逆流，再按击杀 / 移动 / 未命中处理，最后检查处女·完美。
 * 普通 SHOOT、意念判官选骰后、哈雷·冲击、要塞·冷酷都从这里落地；cardId 为 null（哈雷、要塞）时没有牌可弃，
 * 也不触发水星·逆流。
 */
export function settleShootResult(
  rolled: ShootRollOutcome,
  shooterID: string,
  targetPlayerID: string,
  cardId: CardID | null,
  opts: SettleOpts,
): SetupState {
  let s = rolled.state;
  if (cardId !== null) {
    s = discardCard(s, shooterID, cardId);
    // 水星·逆流：贿赂者对梦主出牌 → 梦主先收入
    s = applyMercuryReverse(s, shooterID, cardId, targetPlayerID) ?? s;
  }

  if (rolled.result === 'kill') {
    s = killPlayer(s, targetPlayerID, shooterID);
  } else if (rolled.result === 'move') {
    const moved = applyShootMove(s, shooterID, targetPlayerID, cardId, opts);
    // 挂起选层的分支提前结束：命中「移动」的点数不会是 6，不会触发处女·完美
    if (moved.awaitingLayerChoice) return incrementMoveCounter(moved.state);
    s = moved.state;
  }

  // SHOOT 结算完成后检查处女·完美（按最终点数判断是否为 6）
  //   此处覆盖 kill / miss / L1L4 自动移动 / preventMove 情形
  s = settleVirgoPerfect(s, rolled.settledRoll);
  return incrementMoveCounter(s);
}

/**
 * SHOOT 变体共享结算：校验 → 应答窗口 → 掷骰修正 → 结果落地
 * 对照：docs/manual/04-action-cards.md SHOOT 变体 + 死亡宣言
 */
export function applyShootVariant(
  G: SetupState,
  ctx: BGIOCtx,
  targetPlayerID: string,
  cardId: CardID | null,
  rawOpts: ShootVariantOpts,
): SetupState | typeof INVALID_MOVE {
  // 客户端用 null 表示「没传」：统一成 undefined，免得 null 被写进待结算状态
  const opts: ShootVariantOpts = {
    ...rawOpts,
    decreeId: rawOpts.decreeId ?? undefined,
    preventMove: rawOpts.preventMove ?? undefined,
  };
  const shooterID = ctx.currentPlayer;
  const checked = validateShootRequest(G, shooterID, targetPlayerID, cardId, opts);
  if (checked === INVALID_MOVE) return INVALID_MOVE;

  const responseType = pendingResponseKind(G, checked.shooter, checked.target, opts);
  if (responseType) {
    return {
      ...G,
      pendingShootResponse: buildPendingShootResponse(
        shooterID,
        targetPlayerID,
        cardId,
        opts,
        responseType,
      ),
    };
  }

  // 掷骰交给目标：开闸门，目标报到后由 settleShootDice / settleSudgerDice 接着结算
  // 意念判官·定罪：目标改掷 2 颗骰，掷完挂起等射手挑 1 颗；之后由 resolveSudgerPick 落地
  const resume: DiceResume =
    opts.skill === 'sudger_verdict' && cardId !== null
      ? {
          purpose: 'sudger',
          targetPlayerID,
          cardId,
          deathFaces: checked.deathFaces,
          moveFaces: opts.moveFaces,
          extraOnMove: opts.extraOnMove,
        }
      : {
          purpose: 'shoot',
          shooterID,
          targetPlayerID,
          cardId,
          deathFaces: checked.deathFaces,
          opts,
        };
  if (resume.purpose === 'shoot') return offerShootRoll(G, shooterID, targetPlayerID, resume);
  return openDiceGate(G, {
    by: shooterID,
    target: targetPlayerID,
    rollers: [targetPlayerID],
    resume,
  })!;
}

/** docs/manual/05-dream-thieves.md 天蝎：只有在掷骰前声明才多掷一颗，放弃保留本回合次数。 */
export function offerShootRoll(
  G: SetupState,
  shooterID: string,
  targetPlayerID: string,
  resume: ShootChoiceResume,
): SetupState {
  const shooter = G.players[shooterID]!;
  if (
    shooter.characterId === 'thief_scorpius' &&
    !isMazeSkillDisabled(G, shooterID) &&
    canUseSkill(shooter, SCORPIUS_SKILL_ID, 'ownTurnOncePerTurn')
  ) {
    return {
      ...G,
      pendingShootSkillChoice: { kind: 'scorpius', shooterID, targetPlayerID, roll: null, resume },
    };
  }
  return openDiceGate(G, {
    by: shooterID,
    target: targetPlayerID,
    rollers: [targetPlayerID],
    resume,
  })!;
}

function recordShootSettlement(
  G: SetupState,
  settledRoll: number,
  outcome: ShootOutcome | 'pending',
): SetupState {
  if (!G.lastDiceRoll) return G;
  return {
    ...G,
    lastDiceRoll: { ...G.lastDiceRoll, settlement: { kind: 'shoot', settledRoll, outcome } },
  };
}

/** docs/manual/05-dream-thieves.md 灵雕师、金牛：目标掷完后射手决定，原效果等应答后才落地。 */
export function settleShootDice(
  G: SetupState,
  resume: ShootDiceResume,
  random: BGIORandom,
): SetupState {
  const { shooterID, targetPlayerID, cardId, deathFaces, opts, hornTargetRoll } = resume;
  if (!G.players[targetPlayerID]?.isAlive || isMazeTargetImmune(G, targetPlayerID)) return G;
  if (hornTargetRoll !== undefined) {
    const horn = random.D6();
    const result =
      applyTaurusHorn(hornTargetRoll, horn) === 'kill'
        ? 'kill'
        : resolveShootCustom(hornTargetRoll, deathFaces, opts.moveFaces);
    const settled = settleShootResult(
      { state: G, result, settledRoll: hornTargetRoll },
      shooterID,
      targetPlayerID,
      cardId,
      opts,
    );
    return recordShootSettlement(settleVirgoPerfect(settled, horn), hornTargetRoll, result);
  }
  const rolled = rollShootOutcome(
    G,
    shooterID,
    targetPlayerID,
    cardId,
    { deathFaces, moveFaces: opts.moveFaces },
    random,
    {
      terroristPenalty: opts.terroristPenalty,
      haleyImpact: opts.skill === 'haley_impact',
      scorpius: resume.scorpius,
      imperial: resume.world === 'imperial',
    },
  );
  const shooter = G.players[shooterID]!;
  if (!isMazeSkillDisabled(G, shooterID)) {
    const soulSculptor = shooter.characterId === 'thief_soul_sculptor';
    const taurus =
      shooter.characterId === 'thief_taurus' &&
      rolled.result !== 'kill' &&
      (resume.world === 'imperial' || (cardId !== null && isTaurusHornCard(cardId)));
    if (soulSculptor || taurus) {
      return {
        ...recordShootSettlement(rolled.state, rolled.settledRoll, 'pending'),
        pendingShootSkillChoice: {
          kind: soulSculptor ? 'soulSculptor' : 'taurus',
          shooterID,
          targetPlayerID,
          roll: rolled.settledRoll,
          resume,
        },
      };
    }
  }
  const settled = settleShootResult(rolled, shooterID, targetPlayerID, cardId, opts);
  return recordShootSettlement(settled, rolled.settledRoll, rolled.result);
}

export function respondToShootSkill(
  G: SetupState,
  actorID: string,
  activate: boolean,
): SetupState | typeof INVALID_MOVE {
  const pending = G.pendingShootSkillChoice;
  if (!pending || pending.shooterID !== actorID) return INVALID_MOVE;
  if (activate && isMazeSkillDisabled(G, actorID)) return INVALID_MOVE;
  const { shooterID, targetPlayerID } = pending;
  const cleared = { ...G, pendingShootSkillChoice: null };
  if (pending.kind === 'scorpius') {
    const state = activate ? markSkillUsed(cleared, actorID, SCORPIUS_SKILL_ID) : cleared;
    return openDiceGate(state, {
      by: shooterID,
      target: targetPlayerID,
      rollers: [targetPlayerID],
      resume: activate ? { ...pending.resume, scorpius: true } : pending.resume,
    })!;
  }
  const { resume, roll } = pending;
  if (pending.kind === 'taurus' && activate) {
    return openDiceGate(cleared, {
      by: shooterID,
      target: targetPlayerID,
      rollers: [shooterID],
      resume: { ...resume, hornTargetRoll: roll },
    })!;
  }
  const settledRoll = activate
    ? applySoulSculptorCarve(G.players[targetPlayerID]!.hand.length)
    : roll;
  const result = resolveShootCustom(settledRoll, resume.deathFaces, resume.opts.moveFaces);
  return settleShootResult(
    { state: cleared, result, settledRoll },
    shooterID,
    targetPlayerID,
    resume.cardId,
    resume.opts,
  );
}

/** 意念判官·定罪的 2 颗骰子掷完：挂起等射手挑 1 颗；目标在掷完前已不在场时不再结算 */
export function settleSudgerDice(
  G: SetupState,
  resume: Extract<DiceResume, { purpose: 'sudger' }>,
  random: BGIORandom,
): SetupState {
  if (!G.players[resume.targetPlayerID]?.isAlive) return G;
  const rollA = random.D6();
  const rollB = random.D6();
  const { targetPlayerID, cardId, deathFaces, moveFaces, extraOnMove } = resume;
  return {
    ...G,
    pendingSudgerRolls: {
      rollA,
      rollB,
      targetPlayerID,
      cardId,
      deathFaces,
      moveFaces,
      extraOnMove,
    },
  };
}

/**
 * 意念判官选骰后的结算：按选中的那颗得出结果，再走与普通 SHOOT 同一个结果落地。
 * 选中的那颗写入 lastShootRoll；骰面取自挂起时记下的参数表与死亡宣言。
 * 对照：docs/manual/05-dream-thieves.md 意念判官 261 行
 */
export function settleSudgerPick(
  G: SetupState,
  shooterID: string,
  pick: 'A' | 'B',
): SetupState | typeof INVALID_MOVE {
  const pending = G.pendingSudgerRolls;
  if (!pending) return INVALID_MOVE;
  const chosenRoll = applySudgerVerdict(pending.rollA, pending.rollB, pick);
  // 目标是梦主时，要塞世界观对选中的那颗再 -1（两颗骰同减，不改变挑哪颗更有利）
  const settledRoll = applyFortressWorldRoll(G, pending.targetPlayerID, chosenRoll);
  const rolled: ShootRollOutcome = {
    state: { ...G, pendingSudgerRolls: null, lastShootRoll: chosenRoll },
    result: resolveShootCustom(settledRoll, pending.deathFaces, pending.moveFaces),
    settledRoll,
  };
  return settleShootResult(rolled, shooterID, pending.targetPlayerID, pending.cardId, {
    extraOnMove: pending.extraOnMove,
  });
}

/**
 * 按牌 id 取参数表后结算：出牌 move 与技能复用 SHOOT 结算时用。
 * 牌不在参数表里（不是 SHOOT 类）一律视为非法。
 */
export function applyShootByCard(
  G: SetupState,
  ctx: BGIOCtx,
  targetPlayerID: string,
  cardId: CardID,
  extra: Pick<ShootVariantOpts, 'decreeId' | 'preventMove' | 'skill'> = {},
): SetupState | typeof INVALID_MOVE {
  const profile = getShootProfile(cardId);
  if (!profile) return INVALID_MOVE;
  return applyShootVariant(G, ctx, targetPlayerID, cardId, { ...profile, ...extra });
}

/**
 * 应答结束后重入 SHOOT 结算：传入的状态应已清掉 pendingShootResponse，
 * 射手回到发起者身份，参数按待应答状态还原。
 */
export function resumeShootAfterResponse(
  G: SetupState,
  ctx: BGIOCtx,
  pending: PendingShootResponse,
  skips: Pick<ShootVariantOpts, 'skipPiscesCheck' | 'skipTerroristCheck' | 'terroristPenalty'>,
): SetupState | typeof INVALID_MOVE {
  const shooterCtx: BGIOCtx = { ...ctx, currentPlayer: pending.shooterID };
  return applyShootVariant(G, shooterCtx, pending.targetPlayerID, pending.cardId, {
    ...shootOptsFromPending(pending),
    ...skips,
  });
}

/**
 * 计算 SHOOT 命中 move 时，目标可去的相邻层列表（排除迷失层 0）。
 *   L1 → [2] | L4 → [3] | L2 → [1,3] | L3 → [2,4]
 *   对照：docs/manual/04-action-cards.md "移动到相邻的另一层梦境的效果不会让玩家进入迷失层"
 */
export function computeShootMoveChoices(currentLayer: number): number[] {
  const adj: number[] = [];
  if (currentLayer - 1 >= 1) adj.push(currentLayer - 1);
  if (currentLayer + 1 <= 4) adj.push(currentLayer + 1);
  return adj;
}
