// 掷骰弹层：引擎在掷骰之前停下等被点名的人报到。被点名且还没掷的人看到「掷骰」按钮，
// 其他人看到等待进度（多人时「正在等待其他玩家 x/n」，已掷的打勾）。点数由引擎在全员报到后掷出，
// 结果在本弹层内落定后揭示。到时限由服务端（本地对局由 Worker）代掷；固定场景不推进，不显示倒计时。
// 参与者用聚焦弹层，旁观者用不抢焦点的轻量面板。

import { useEffect, useRef, useState } from 'react';
import { useReducedMotionConfig } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Check, Dices, Hourglass } from 'lucide-react';
import { DICE_ROLL_TIMEOUT_MS } from '@icgame/game-engine';
import { useSoundEffect } from '../../../hooks/useSoundEffect';
import { Dialog } from '../../ui/dialog';
import { ThreeDiceStage } from '../../Die/ThreeDiceStage';
import { Die3D } from '../../Die/Die3D';
import type { MatchController } from '../controllerTypes';
import { monotonicNow, useSecondClock } from '../deadline';
import {
  diceConclusions,
  diceFaceHint,
  diceGateModel,
  diceRuleHint,
  diceSecondsLeft,
} from '../model/diceGate';

const PARTICIPANT_TIMING = { rollSeconds: 0.85, autoCloseMs: 2600 };
const OBSERVER_TIMING = { rollSeconds: 0.55, autoCloseMs: 1600 };

/** 剩余秒数：联机读服务端截止时间，本地从看到闸门起算，固定场景没有 */
function useDiceSeconds(controller: MatchController, gateId: number | null): number | null {
  const local = controller.kind === 'local' && gateId !== null;
  // 按「上一次渲染时记下的闸门」在渲染中重置起点，不经 effect
  const [seen, setSeen] = useState<{ id: number; at: number } | null>(null);
  if (local && seen?.id !== gateId) setSeen({ id: gateId, at: monotonicNow() });
  const now = useSecondClock(local);
  if (controller.kind === 'remote') return controller.turn.deadlineSeconds;
  if (!local || seen === null) return null;
  return diceSecondsLeft(seen.at, now, DICE_ROLL_TIMEOUT_MS);
}

export function DiceGatePanel({ controller }: { controller: MatchController }) {
  if (!controller.view) return null;
  return (
    <DicePresentation
      key={`${controller.view.matchId}:${controller.viewerSeat}`}
      controller={controller}
    />
  );
}

function DicePresentation({ controller }: { controller: MatchController }) {
  const { t } = useTranslation();
  const { viewerSeat } = controller;
  const pending = diceGateModel(controller.view, viewerSeat || null);
  const latestResult = controller.view?.lastDiceRoll;
  const seconds = useDiceSeconds(controller, pending?.id ?? null);
  const [closedGate, setClosedGate] = useState<number>();
  const [closedResult, setClosedResult] = useState(
    controller.kind === 'fixture' ? undefined : latestResult?.id,
  );
  const [sentFor, setSentFor] = useState<number | null>(null);
  const reducedMotion = useReducedMotionConfig() === true;
  const result = latestResult?.id !== closedResult ? latestResult : null;
  const gate = result ? null : pending;
  const current = result ?? gate;
  const participant =
    !!viewerSeat &&
    !!current &&
    (viewerSeat === current.by ||
      viewerSeat === current.target ||
      !!gate?.rollers.some((roller) => roller.mine) ||
      !!result?.rolls.some((row) => row.player === viewerSeat));
  const timing = participant ? PARTICIPANT_TIMING : OBSERVER_TIMING;
  const rollSeconds = reducedMotion ? 0 : timing.rollSeconds;
  const { autoCloseMs } = timing;
  const resultId = result?.id;
  const [failedGate, setFailedGate] = useState<number>();
  const [settledId, setSettledId] = useState<number>();
  const startedId = useRef<number>(undefined);
  const soundedId = useRef<number>(undefined);
  const play = useSoundEffect();
  if (reducedMotion && resultId !== undefined && settledId !== resultId) {
    setSettledId(resultId);
  }
  const settled = resultId !== undefined && settledId === resultId;

  useEffect(() => {
    if (resultId === undefined || settled) return;
    if (startedId.current !== resultId) {
      startedId.current = resultId;
      play('dice-start');
    }
    const timer = window.setTimeout(() => setSettledId(resultId), rollSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [resultId, settled, rollSeconds, play]);

  useEffect(() => {
    if (resultId === undefined || !settled) return;
    if (soundedId.current !== resultId) {
      soundedId.current = resultId;
      play('dice-land');
    }
    const timer = window.setTimeout(() => setClosedResult(resultId), autoCloseMs);
    return () => window.clearTimeout(timer);
  }, [resultId, settled, autoCloseMs, play]);
  if (!current) return null;

  const name = (id: string) => (id === viewerSeat ? t('fx.you') : controller.nicknameOf(id));
  if (gate && (gate.id === closedGate || controller.winner)) {
    return participant && !controller.winner ? (
      <button
        type="button"
        className="tabletop-dice-resume"
        onClick={() => setClosedGate(undefined)}
      >
        {t('diceGate.resume')}
      </button>
    ) : null;
  }

  const showStage = participant && !reducedMotion && failedGate !== current.id;
  const close = () => (result ? setClosedResult(result.id) : setClosedGate(gate?.id));
  const sent = !!gate && sentFor === gate.id;
  const rule = diceRuleHint(current.purpose, current.rule);
  const faces = diceFaceHint(current.rule, t('diceGate.separator'));
  const conclusions = result && settled ? diceConclusions(result) : [];
  const roll = async () => {
    if (!gate?.canRoll || sent) return;
    setSentFor(gate.id);
    const outcome = await controller.makeMove('rollDice', []);
    if (!outcome.ok) setSentFor(null);
  };
  const content = (
    <>
      <header className="tabletop-dialog-header">
        <span>{t(`diceGate.purpose.${current.purpose}`)}</span>
        <button type="button" onClick={close}>
          {t('diceGate.close')}
        </button>
      </header>
      {participant && (
        <h2>
          {t(
            gate
              ? gate.canRoll && !sent
                ? 'diceGate.ready'
                : 'diceGate.waitingTitle'
              : 'diceGate.resultTitle',
          )}
        </h2>
      )}
      {current.by && (
        <p className="tabletop-dice-description">
          {current.target
            ? t('diceGate.versus', { by: name(current.by), target: name(current.target) })
            : t('diceGate.by', { by: name(current.by) })}
        </p>
      )}
      {gate && (
        <p className="tabletop-dice-rule">
          {t(rule.key, rule.params)}
          {faces && <small>{t(faces.key, faces.params)}</small>}
        </p>
      )}
      {(participant || result) && (
        <div className="tabletop-dice-stage" data-rolling={(sent && !reducedMotion) || undefined}>
          {showStage ? (
            <ThreeDiceStage
              values={result ? result.rolls.flatMap((row) => row.dice) : [1]}
              resultId={resultId}
              rollSeconds={rollSeconds}
              settled={settled}
              onFallback={() => setFailedGate(current.id)}
            />
          ) : (
            participant && <div className="tabletop-dice-floor" />
          )}
          {gate && !showStage && (
            <div className="tabletop-dice-preview" aria-hidden>
              <Die3D value={1} size={64} seconds={0} spin={0} />
            </div>
          )}
          {result && (
            <div className="tabletop-dice-results">
              {result.rolls.map((row) => (
                <div key={row.player}>
                  <span>{name(row.player)}</span>
                  {!showStage && (
                    <div aria-hidden>
                      {row.dice.map((value, i) => (
                        <Die3D
                          key={`${result.id}:${row.player}:${i}`}
                          value={value}
                          size={participant ? 64 : 28}
                          spin={2 + (i % 2)}
                          seconds={settled ? 0 : rollSeconds}
                        />
                      ))}
                    </div>
                  )}
                  {settled && (
                    <strong>
                      {t('diceGate.points', { n: row.dice.join(t('diceGate.separator')) })}
                    </strong>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {gate && gate.rollers.length > 1 && (
        <ul className="tabletop-dice-rollers" data-testid="dice-gate-rollers">
          {gate.rollers.map((r) => (
            <li key={r.id} data-rolled={r.rolled || undefined}>
              {r.rolled ? <Check size={14} aria-hidden /> : <Hourglass size={14} aria-hidden />}
              {name(r.id)}
            </li>
          ))}
        </ul>
      )}
      <div className="tabletop-dice-status" role="status">
        {gate ? (
          sent ? (
            t('diceGate.sent')
          ) : gate.canRoll ? null : (
            t('diceGate.waiting', { done: gate.rolledCount, total: gate.rollers.length })
          )
        ) : settled ? (
          <ul className="tabletop-dice-conclusions">
            {conclusions.map(({ key, params, tone, player, die }) => (
              <li key={player ?? die ?? key} data-tone={tone}>
                {die && <small>{t('diceGate.die', { n: die })}</small>}
                {t(key, { ...params, ...(player === undefined ? {} : { name: name(player) }) })}
              </li>
            ))}
          </ul>
        ) : (
          t('diceGate.rolling')
        )}
      </div>
      {settled && faces && (
        <p className="tabletop-dice-description">{t(faces.key, faces.params)}</p>
      )}
      {gate && seconds !== null && (
        <p className="tabletop-dice-description">{t('diceGate.auto', { n: seconds })}</p>
      )}
      {gate?.canRoll && (
        <button
          type="button"
          className="tabletop-primary"
          data-testid="dice-roll-button"
          disabled={sent}
          onClick={() => void roll()}
        >
          <Dices size={18} aria-hidden />
          {t(sent ? 'diceGate.rollSent' : 'diceGate.roll')}
        </button>
      )}
    </>
  );

  return participant ? (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      blocking={false}
      showClose={false}
      className="tabletop-dice-dialog"
      data-testid="dice-gate"
      aria-label={t('diceGate.aria')}
    >
      {content}
    </Dialog>
  ) : (
    <section
      className="tabletop-dice-dialog tabletop-dice-observer"
      data-testid="dice-gate"
      data-role="observer"
      aria-label={t('diceGate.aria')}
    >
      {result && settled && (
        <i
          key={result.id}
          className="tabletop-dice-timer"
          style={{ animationDuration: `${autoCloseMs}ms` }}
          aria-hidden
        />
      )}
      {content}
    </section>
  );
}
