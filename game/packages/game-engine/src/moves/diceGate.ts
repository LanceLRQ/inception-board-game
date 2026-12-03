// 掷骰闸门：规则上由玩家掷的骰子，引擎在掷之前停下，等被点名的人各自报到（rollDice），
// 全员报到后才用引擎自己的随机源一次掷完并续接原来的结算（续接见 diceMoves.ts）。
// 点数在报到齐之前不存在，客户端既改不了也看不到；一次结算一道闸门，同一次里的几颗骰子一起掷出。
// 这里只放类型、开闸、公开判定规则与点数记录，不引用续接结算。

import type { CardID } from '@icgame/shared';
import { RED_DICE_FACES, type ShootOutcome } from '../dice.js';
import { hasEffectiveMasterSkill } from '../engine/skills/masterSkillAccess.js';
import { shouldJupiterThunderKill } from '../engine/skills/masterSkills.js';
import type { SetupState } from '../setup.js';
import type { BGIORandom } from './common.js';
import { getShootProfile } from './shootProfiles.js';
import type { ShootVariantOpts } from './shootResolution.js';

/** 这次掷骰为了什么 */
export type DicePurpose = DiceResume['purpose'];

/** 续接参数：掷完后按它接着结算；可能含秘密，不进视图 */
export type DiceResume =
  /** SHOOT 类：目标掷（发动毒针时由目标掷两颗）；号角再开一道由射手掷的闸门 */
  | {
      purpose: 'shoot';
      shooterID: string;
      targetPlayerID: string;
      cardId: CardID | null;
      deathFaces: number[];
      opts: ShootVariantOpts;
      scorpius?: true;
      /** 号角的第二道闸门保留目标的最终点数。 */
      hornTargetRoll?: number;
      world?: 'imperial';
    }
  /** 意念判官·定罪：目标掷 2 颗，掷完由射手挑 1 颗 */
  | {
      purpose: 'sudger';
      targetPlayerID: string;
      cardId: CardID;
      deathFaces: number[];
      moveFaces: number[];
      extraOnMove: ShootVariantOpts['extraOnMove'];
    }
  /** 皇城世界观视为 SHOOT：目标掷，金牛·号角的骰子由射手掷 */
  | { purpose: 'imperial'; shooterID: string; targetID: string; scorpius?: true }
  /** 金星·镜界复制 SHOOT：目标掷 */
  | { purpose: 'venusMirror'; selfID: string; targetID: string; discardedCardIds: CardID[] }
  /** 冥王星·地狱：盗梦者抽牌数按骰子 */
  | { purpose: 'pluto'; playerID: string; ariesExtra: number | null }
  | { purpose: 'joker'; playerID: string }
  | { purpose: 'geminiChoice'; playerID: string }
  | { purpose: 'geminiSync'; playerID: string }
  | { purpose: 'martyr'; playerID: string; direction: 'increase' | 'decrease'; cap: number }
  /** 深空坠落：该层的盗梦者各掷 1 颗 */
  | { purpose: 'spaceFall'; layer: number }
  /**
   * 港口·海啸：存活的盗梦者各掷 1 颗；roundsLeft 含本轮。
   * 海啸之后接金币金库的三选一（coinVaultLayer），由解封触发时再接解封成功的后续（unlockerID）。
   */
  | {
      purpose: 'tsunami';
      roundsLeft: number;
      coinVaultLayer: number | null;
      unlockerID: string | null;
    };

export type ShootDiceResume = Extract<DiceResume, { purpose: 'shoot' }>;
export type ShootChoiceResume = Extract<DiceResume, { purpose: 'shoot' | 'imperial' }>;

export interface PendingDiceRoll {
  /** 第几次掷骰（递增，与 lastDiceRoll.id 同一序列） */
  id: number;
  purpose: DicePurpose;
  /** 发起者（SHOOT 的射手、技能的使用者）；梦魇与世界观触发的为 null */
  by: string | null;
  /** 被针对的人（SHOOT 的目标），没有为 null */
  target: string | null;
  /** 被点名掷骰的人（按座次） */
  rollers: string[];
  /** 已经掷过的人 */
  rolled: string[];
  resume: DiceResume;
}

export interface DiceRollRecord {
  player: string;
  dice: number[];
}

/** 只含公开判定信息，不包含续接参数。 */
export type DiceRuleContext =
  | {
      kind: 'shoot';
      deathFaces: readonly number[];
      moveFaces: readonly number[];
      hornTargetRoll?: number;
      poison?: true;
    }
  | { kind: 'spaceFall'; layer: number };

export type DiceSettlement =
  | { kind: 'shoot'; settledRoll: number; outcome: ShootOutcome | 'pending' }
  | { kind: 'sudger'; effectiveA: number; effectiveB: number }
  | { kind: 'draw'; count: number }
  | { kind: 'heartLock'; from: number; to: number };

export interface LastDiceRoll {
  id: number;
  purpose: DicePurpose;
  by: string | null;
  target: string | null;
  rolls: DiceRollRecord[];
  /** 旧存档可能没有展示所需的判定与结算信息。 */
  rule?: DiceRuleContext;
  settlement?: DiceSettlement;
}

export function diceRuleContext(G: SetupState, resume: DiceResume): DiceRuleContext | undefined {
  const { purpose } = resume;
  if (purpose === 'spaceFall') return { kind: 'spaceFall', layer: resume.layer };
  if (
    purpose !== 'shoot' &&
    purpose !== 'sudger' &&
    purpose !== 'imperial' &&
    purpose !== 'venusMirror'
  ) {
    return undefined;
  }

  const { deathFaces: baseDeathFaces, moveFaces } =
    purpose === 'shoot'
      ? { deathFaces: resume.deathFaces, moveFaces: resume.opts.moveFaces }
      : purpose === 'sudger'
        ? resume
        : getShootProfile('action_shoot')!;
  const hornTargetRoll = purpose === 'shoot' ? resume.hornTargetRoll : undefined;
  const shooterID = purpose === 'shoot' || purpose === 'imperial' ? resume.shooterID : null;
  const thunderLayer =
    hornTargetRoll === undefined &&
    shooterID &&
    hasEffectiveMasterSkill(G, shooterID, 'dm_jupiter_peak')
      ? G.players[shooterID]!.currentLayer
      : 0;
  const deathFaces = RED_DICE_FACES.filter(
    (face) =>
      baseDeathFaces.includes(face) ||
      shouldJupiterThunderKill('dm_jupiter_peak', thunderLayer, face),
  );
  return {
    kind: 'shoot',
    deathFaces,
    moveFaces: moveFaces.filter((face) => !deathFaces.includes(face)),
    ...(hornTargetRoll === undefined ? {} : { hornTargetRoll }),
    ...((purpose === 'shoot' || purpose === 'imperial') && resume.scorpius ? { poison: true } : {}),
  };
}

/** 开一道闸门；没有人要掷时返回 null（调用方照没有骰子处理） */
export function openDiceGate(
  G: SetupState,
  spec: {
    by: string | null;
    target: string | null;
    rollers: readonly string[];
    resume: DiceResume;
  },
): SetupState | null {
  if (spec.rollers.length === 0) return null;
  return {
    ...G,
    pendingDiceRoll: {
      id: (G.lastDiceRoll?.id ?? 0) + 1,
      purpose: spec.resume.purpose,
      by: spec.by,
      target: spec.target,
      rollers: [...spec.rollers],
      rolled: [],
      resume: spec.resume,
    },
  };
}

/**
 * 记下每颗骰子归谁的随机源：第 i 次 D6 记到 ownerOf(i) 名下，其余随机照常透传。
 * 结算代码不用知道闸门，照常调 D6 即可。
 */
export function recordingRandom(
  random: BGIORandom,
  ownerOf: (index: number) => string,
): { random: BGIORandom; rolls: () => DiceRollRecord[] } {
  const rows: DiceRollRecord[] = [];
  let count = 0;
  const record = (value: number): number => {
    const player = ownerOf(count++);
    const row = rows.find((r) => r.player === player);
    if (row) row.dice.push(value);
    else rows.push({ player, dice: [value] });
    return value;
  };
  return {
    random: { ...random, D6: () => record(random.D6()) },
    rolls: () => rows.map((r) => ({ player: r.player, dice: [...r.dice] })),
  };
}
