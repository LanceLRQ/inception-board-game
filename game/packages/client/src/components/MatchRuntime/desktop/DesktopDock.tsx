import { useContext, useEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { useReducedMotionConfig } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { MatchController } from '../controllerTypes';
import {
  cardCategoryOf,
  cardTargetKind,
  cardVerdict,
  isBlockedInAction,
} from '../model/handDerive';
import { computeHandFan } from '../model/handFan';
import { useHandSelection } from '../shared/HandSelection';
import { MyBribeCards } from '../shared/MyBribeCards';
import { DockHandCard } from './DockHandCard';
import { DockOps } from './DockOps';
import { FxPlaybackContext } from '../fx/useFxPlayer';
import { arrivingHandIndices } from '../fx/fxQueue';

export function DesktopDock({
  controller,
  tools,
  variant = 'desktop',
}: {
  controller: MatchController;
  tools?: ReactNode;
  variant?: 'desktop' | 'mobile';
}) {
  const { t } = useTranslation();
  const { hand, turn, winner, preview, play, actions, viewerSeat } = controller;
  const { commit } = play;
  const handList = useRef<HTMLDivElement>(null);
  const playback = useContext(FxPlaybackContext);
  const reduced = useReducedMotionConfig() === true;
  const arriving = useMemo(
    () =>
      reduced
        ? new Set<number>()
        : arrivingHandIndices(
            hand.items.map((item) => item.card),
            viewerSeat,
            playback,
          ),
    [reduced, hand.items, viewerSeat, playback],
  );
  const { readingItem, hoveredItem, select, hover } = useHandSelection();
  const verdictCtx = { isMyTurn: turn.isMine, turnPhase: turn.phase, winner };
  const verdict = readingItem ? cardVerdict(readingItem, verdictCtx) : null;
  const mayCommit =
    turn.isMine &&
    turn.phase === 'action' &&
    !turn.actionsBlocked &&
    !winner &&
    play.pending === null;
  const canCommitSelected =
    mayCommit &&
    readingItem !== null &&
    verdict?.canPlay === true &&
    !arriving.has(readingItem.index);
  const inDiscard = turn.phase === 'discard' && hand.mustDiscard;
  const showActions = inDiscard ? actions.discardSelected > 0 : readingItem !== null;
  const hasCards = hand.available && hand.items.length > 0;
  const desktop = variant === 'desktop';
  const activeIndex = hoveredItem?.index ?? readingItem?.index ?? null;
  const fan = desktop ? computeHandFan(hand.items.length, activeIndex) : [];
  useEffect(() => {
    if (!desktop || !hasCards) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const { key } = event;
      const digit = /^[1-9]$/.test(key);
      if (!digit && key !== 'Enter' && key !== 'Escape') return;
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;

      const editable = 'input, textarea, select, [contenteditable]';
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target?.closest(editable) || document.activeElement?.closest(editable)) return;
      const dialogs = document.querySelectorAll(
        '[role="dialog"], [aria-modal="true"], dialog[open]',
      );
      if (
        Array.from(dialogs).some((dialog) => {
          if (dialog.closest('[hidden], [data-closed]')) return false;
          const { display, visibility } = getComputedStyle(dialog);
          return display !== 'none' && visibility !== 'hidden';
        })
      )
        return;

      if (digit) {
        const item = hand.items[Number(key) - 1];
        if (!item || arriving.has(item.index)) return;
        select(readingItem?.index === item.index ? null : item.index);
        handList.current
          ?.querySelectorAll<HTMLButtonElement>('.tabletop-hand-card')
          [item.index]?.focus();
      } else if (key === 'Escape') {
        if (!readingItem) return;
        select(null);
      } else {
        const control = target?.closest('button, a[href], summary, [role="button"], [role="link"]');
        if (
          !readingItem ||
          !canCommitSelected ||
          (control && !control.matches('.tabletop-hand-card'))
        )
          return;
        commit(readingItem.card);
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [desktop, hasCards, hand.items, arriving, readingItem, select, canCommitSelected, commit]);

  const note = inDiscard
    ? t('desktop.dock.discardSelection', {
        required: actions.discardRequired,
        selected: actions.discardSelected,
      })
    : verdict && !verdict.canPlay
      ? t(`handInfo.verdict.${verdict.reason}`)
      : readingItem
        ? t('desktop.dock.selected', { card: readingItem.name })
        : t('desktop.dock.selectionHint');

  return (
    <section
      aria-label={t('dock.hand')}
      data-testid="hand-dock"
      className="tabletop-hand-panel"
      data-empty={!hasCards || undefined}
    >
      <div className="tabletop-section-heading">
        <div className="tabletop-hand-title">
          <h2>{t('desktop.dock.myHand')}</h2>
          <span>{t('desktop.dock.cardCount', { count: hand.items.length })}</span>
          <MyBribeCards view={controller.view} viewerSeat={controller.viewerSeat} />
          {tools}
        </div>
        {hasCards && <DockOps controller={controller} />}
      </div>
      {desktop && (
        <span className="tabletop-drop-zone" role="status">
          释放打出
        </span>
      )}
      <div
        ref={handList}
        className="tabletop-hand"
        data-testid="human-hand"
        style={desktop ? ({ '--hand-count': hand.items.length } as CSSProperties) : undefined}
      >
        {hasCards ? (
          hand.items.map((item) => {
            const target = cardTargetKind(item.card, controller.playRole);
            return (
              <DockHandCard
                key={`${item.card}-${item.index}`}
                item={item}
                category={cardCategoryOf(item.card)}
                targetText={target ? t(`desktop.hand.target.${target}`) : null}
                fan={fan[item.index]}
                active={desktop && item.index === activeIndex}
                reduced={reduced}
                reading={readingItem?.index === item.index}
                blocked={isBlockedInAction(item, verdictCtx)}
                arriving={arriving.has(item.index)}
                desktop={desktop}
                onHover={(active) => hover(active ? item.index : null)}
                onTap={() => {
                  if (item.mode === 'discard') {
                    hand.tap(item.index);
                    select(item.index);
                  } else select(readingItem?.index === item.index ? null : item.index);
                }}
                onDetail={() => preview.open(item.card)}
                onQuickPlay={
                  desktop && mayCommit && cardVerdict(item, verdictCtx).canPlay
                    ? () => commit(item.card)
                    : undefined
                }
              />
            );
          })
        ) : (
          <div className="tabletop-hand-empty">
            <p>{t('dock.noHand')}</p>
            <DockOps controller={controller} />
          </div>
        )}
      </div>
      {hasCards && (
        <div className="tabletop-hand-actions">
          <p role="status">{note}</p>
          {showActions && (
            <div>
              {readingItem && (
                <button
                  type="button"
                  className="tabletop-secondary"
                  onClick={() => preview.open(readingItem.card)}
                >
                  {t('desktop.dock.details')}
                </button>
              )}
              {inDiscard ? (
                <button
                  type="button"
                  className="tabletop-primary"
                  data-testid="action-confirm-discard"
                  disabled={!actions.canConfirmDiscard}
                  onClick={actions.confirmDiscard}
                >
                  {t('desktop.dock.discard', { count: actions.discardSelected })}
                </button>
              ) : (
                readingItem && (
                  <button
                    type="button"
                    className="tabletop-primary"
                    data-testid="hand-commit-play"
                    disabled={!canCommitSelected}
                    onClick={() => commit(readingItem.card)}
                  >
                    {t('desktop.dock.commit', { card: readingItem.name })}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
