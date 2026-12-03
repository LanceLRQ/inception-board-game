// 掷骰闸门的展示模型：谁被点名、谁已经掷了、本人能不能掷；只读视图里公开的名单（续接参数不在视图里）

import {
  RED_DICE_FACES,
  resolveShootCustom,
  type DicePurpose,
  type DiceRuleContext,
  type LastDiceRoll,
  type MatchView,
} from '@icgame/game-engine';

export interface DiceRollerRow {
  readonly id: string;
  readonly rolled: boolean;
  readonly mine: boolean;
}

export interface DiceGateModel {
  readonly id: number;
  readonly purpose: DicePurpose;
  readonly by: string | null;
  readonly target: string | null;
  readonly rule: DiceRuleContext | undefined;
  readonly rollers: readonly DiceRollerRow[];
  readonly rolledCount: number;
  /** 本人被点名且还没掷 */
  readonly canRoll: boolean;
}

export function diceGateModel(
  view: MatchView | undefined,
  mySeat: string | null,
): DiceGateModel | null {
  const gate = view?.pendingDiceRoll;
  if (!gate) return null;
  const rollers = gate.rollers.map((id) => ({
    id,
    rolled: gate.rolled.includes(id),
    mine: id === mySeat,
  }));
  return {
    id: gate.id,
    purpose: gate.purpose,
    by: gate.by,
    target: gate.target,
    rule: gate.rule,
    rollers,
    rolledCount: rollers.filter((r) => r.rolled).length,
    canRoll: rollers.some((r) => r.mine && !r.rolled),
  };
}

/** 本地对局的掷骰倒计时：从看到闸门起算，剩余整秒数（向上取整，不小于 0） */
export function diceSecondsLeft(seenAt: number, now: number, timeoutMs: number): number {
  return Math.max(0, Math.ceil((timeoutMs - (now - seenAt)) / 1000));
}

interface DiceCopy {
  readonly key: `diceGate.${string}`;
  readonly params?: Record<string, string | number>;
}

interface DiceConclusion extends DiceCopy {
  readonly tone: 'hit' | 'miss' | 'info' | 'accent';
  readonly player?: string;
  readonly die?: number;
}

export function diceRuleHint(purpose: DicePurpose, rule?: DiceRuleContext): DiceCopy {
  if (rule?.kind === 'shoot') {
    if (rule.hornTargetRoll !== undefined) {
      return { key: 'diceGate.rule.horn', params: { target: rule.hornTargetRoll } };
    }
    if (rule.poison) {
      return {
        key: purpose === 'imperial' ? 'diceGate.rule.imperialPoison' : 'diceGate.rule.poison',
      };
    }
  }
  if (rule?.kind === 'spaceFall') {
    return { key: 'diceGate.rule.spaceFallLayer', params: { layer: rule.layer } };
  }
  return { key: `diceGate.rule.${purpose}` };
}

export function diceFaceHint(
  rule: DiceRuleContext | undefined,
  separator: string,
): DiceCopy | null {
  if (rule?.kind !== 'shoot') return null;
  const { deathFaces, moveFaces } = rule;
  const missFaces = RED_DICE_FACES.filter(
    (face) => !deathFaces.includes(face) && !moveFaces.includes(face),
  );
  return {
    key: 'diceGate.faces',
    params: {
      kill: deathFaces.join(separator),
      move: moveFaces.join(separator) || '—',
      miss: missFaces.join(separator) || '—',
    },
  };
}

function shootConclusion(outcome: 'kill' | 'move' | 'miss' | 'pending', n: number): DiceConclusion {
  return {
    key: outcome === 'pending' ? 'diceGate.result.shootPending' : `diceGate.result.${outcome}`,
    params: { n },
    tone: outcome === 'pending' ? 'info' : outcome === 'miss' ? 'miss' : 'hit',
  };
}

/** 用公开骰点和引擎记录的结算信息生成可翻译的结论。 */
export function diceConclusions({
  purpose,
  rolls,
  rule,
  settlement,
}: LastDiceRoll): DiceConclusion[] {
  const [n, second] = rolls[0]?.dice ?? [];
  if (n === undefined) return [{ key: 'diceGate.result.cancelled', tone: 'info' }];
  const revealed = { key: 'diceGate.result.revealed', tone: 'info' } as const;
  const shootRule = rule?.kind === 'shoot' ? rule : undefined;

  switch (purpose) {
    case 'shoot':
    case 'imperial': {
      if (settlement?.kind !== 'shoot') return [revealed];
      const conclusion = shootConclusion(settlement.outcome, settlement.settledRoll);
      const target = shootRule?.hornTargetRoll;
      if (target === undefined) return [conclusion];
      if (n > target && settlement.outcome === 'kill') {
        return [
          {
            key: 'diceGate.result.hornKill',
            params: { n, target },
            tone: 'hit',
          },
        ];
      }
      return [conclusion, { key: 'diceGate.result.hornBase', params: { n, target }, tone: 'info' }];
    }
    case 'venusMirror':
      return shootRule
        ? [shootConclusion(resolveShootCustom(n, shootRule.deathFaces, shootRule.moveFaces), n)]
        : [revealed];
    case 'sudger':
      if (!shootRule || settlement?.kind !== 'sudger') return [revealed];
      return [settlement.effectiveA, settlement.effectiveB].map((point, index) => ({
        ...shootConclusion(
          resolveShootCustom(point, shootRule.deathFaces, shootRule.moveFaces),
          point,
        ),
        die: index + 1,
      }));
    case 'pluto':
    case 'joker':
    case 'geminiChoice': {
      const base = purpose === 'geminiChoice' ? n + (second ?? 0) : n;
      if (settlement?.kind !== 'draw') {
        return [{ key: 'diceGate.result.drawByDice', params: { n: base }, tone: 'accent' }];
      }
      return [
        {
          key: purpose === 'pluto' ? 'diceGate.result.baseDraw' : 'diceGate.result.draw',
          params: { n: settlement.count, base },
          tone: 'accent',
        },
      ];
    }
    case 'geminiSync':
    case 'martyr': {
      const changed = settlement?.kind === 'heartLock' && settlement.from !== settlement.to;
      const threshold = purpose === 'geminiSync' ? 4 : 3;
      const lock: DiceConclusion =
        settlement?.kind === 'heartLock'
          ? changed
            ? {
                key: 'diceGate.result.heartLock',
                params: { from: settlement.from, to: settlement.to },
                tone: 'accent',
              }
            : { key: 'diceGate.result.heartLockSame', params: { n: settlement.to }, tone: 'info' }
          : {
              key:
                n < threshold
                  ? 'diceGate.result.heartLockUnchanged'
                  : purpose === 'geminiSync'
                    ? 'diceGate.result.heartLockReduce'
                    : 'diceGate.result.heartLockAdjust',
              tone: n < threshold ? 'info' : 'accent',
            };
      return purpose === 'martyr'
        ? [lock, { key: 'diceGate.result.sacrificeLimbo', tone: 'info' }]
        : [lock];
    }
    case 'spaceFall':
    case 'tsunami':
      return rolls.flatMap(({ player, dice: [point] }): DiceConclusion[] => {
        if (point === undefined) return [];
        if (purpose === 'tsunami') {
          return [
            point === 6
              ? { key: 'diceGate.result.safe', player, params: { n: point }, tone: 'accent' }
              : { key: 'diceGate.result.sweptAway', player, params: { n: point }, tone: 'miss' },
          ];
        }
        if (point >= 5 || (rule?.kind === 'spaceFall' && point === rule.layer)) {
          return [{ key: 'diceGate.result.fall', player, params: { n: point }, tone: 'miss' }];
        }
        return rule?.kind === 'spaceFall'
          ? [{ key: 'diceGate.result.moveLayer', player, params: { n: point }, tone: 'info' }]
          : [{ key: 'diceGate.result.points', player, params: { n: point }, tone: 'info' }];
      });
  }
}
