import { useCallback, useRef, useState } from 'react';
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../../ui/dialog';
import { useTranslation } from 'react-i18next';
import { LayerVaultInfo } from '../shared/LayerVaultInfo';
import { Hourglass } from 'lucide-react';
import { useUnlockResponse } from '../../UnlockResponse/useUnlockResponse';
import {
  computeUnlockResponseState,
  type UnlockResponseBannerState,
} from '../../UnlockResponse/logic';
import type { MatchController, MatchMakeMove } from '../controllerTypes';

interface ResponseWindowProps {
  readonly controller: MatchController;
}

export function ResponseWindow({ controller }: ResponseWindowProps) {
  const { view, viewerSeat } = controller;
  const state = computeUnlockResponseState(view, viewerSeat);
  if (!view || !state.visible) return null;

  // 解封出牌时已记入本回合出牌记录，其他人的放过不会改变这次出牌的序号。
  const key = `${view.matchId}:${viewerSeat}:${view.turnNumber}:${view.playedCardsThisTurn.length}`;
  return <UnlockResponseDialog key={key} controller={controller} state={state} />;
}

function UnlockResponseDialog({
  controller,
  state,
}: ResponseWindowProps & { readonly state: UnlockResponseBannerState }) {
  const { t } = useTranslation();
  const { makeMove } = controller;
  const locked = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const submit = useCallback(
    async (...args: Parameters<MatchMakeMove>) => {
      // 同一渲染内的连点和本地自动放过共用这把锁。
      if (locked.current) return;
      locked.current = true;
      setSubmitted(true);
      const outcome = await makeMove(...args);
      if (!outcome.ok) {
        locked.current = false;
        setSubmitted(false);
      }
    },
    [makeMove],
  );
  const { remainingSec, fraction } = useUnlockResponse({
    timeoutMs: state.timeoutMs,
    makeMove: submit,
    autoPass: controller.kind === 'local',
    deadlineAt: controller.turn.deadlineAt,
  });
  const name = state.unlockerID ? controller.nicknameOf(state.unlockerID) : '—';
  const sub = !state.canCancel
    ? t('response.noCard')
    : remainingSec === null
      ? t('response.noTimer')
      : t('response.countdown', { seconds: remainingSec });

  return (
    <Dialog
      open
      aria-label={t('response.aria')}
      data-testid="unlock-response-window"
      className="tabletop-response-dialog"
    >
      {fraction !== null && (
        <i
          className="absolute left-0 top-0 h-0.5 bg-acc transition-[width] duration-1000 ease-linear"
          style={{ width: `${Math.round(fraction * 100)}%` }}
          data-testid="unlock-response-progress"
        />
      )}
      <DialogHeader>
        <DialogTitle>{t('desktop.response.title')}</DialogTitle>
        <DialogDescription>
          {t('desktop.response.body', { name, layer: state.layer ?? '?' })}
        </DialogDescription>
      </DialogHeader>
      {state.layer !== null && controller.view && (
        <LayerVaultInfo view={controller.view} layer={state.layer} />
      )}
      <DialogFooter>
        <button
          type="button"
          disabled={submitted || !state.canCancel}
          onClick={() => void submit('respondCancelUnlock', [])}
          data-testid="unlock-response-cancel"
          className="tabletop-primary"
        >
          {t('response.play')}
        </button>
        <button
          type="button"
          disabled={submitted}
          onClick={() => void submit('passResponse', [])}
          data-testid="unlock-response-pass"
          className="tabletop-secondary"
        >
          {t('response.pass')}
        </button>
      </DialogFooter>
      <p className="mt-2 flex items-center gap-1 font-mono text-xs text-dim">
        <Hourglass className="size-3 shrink-0" aria-hidden />
        {sub}
      </p>
    </Dialog>
  );
}
