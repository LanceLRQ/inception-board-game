import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { History } from 'lucide-react';
import type { MatchEvent } from '@icgame/game-engine';
import type { MatchSource } from '../../../match/matchSource';
import type { EventBatch } from '../../../match/eventFeed';
import { getCardImageUrl } from '../../../lib/cardImages';
import { getCardName } from '../../../lib/cards';
import { CardArt } from '../../CardArt';
import { Dialog, DialogTitle } from '../../ui/dialog';
import { mergePublicHistory, groupPublicHistory, describeHistoryEvent } from './historyEntries';

const LIVE_EVENT_KINDS = new Set([
  'card_played',
  'cards_discarded',
  'player_moved',
  'player_died',
  'player_revived',
  'heart_lock_changed',
  'unlock_resolved',
  'vault_opened',
  'vault_peeked',
  'dice_rolled',
  'bribe_dealt',
  'nightmare_revealed',
  'game_over',
]);

const HistoryContext = createContext<{
  open: () => void;
  recent: readonly MatchEvent[];
  nicknameOf: (id: string) => string;
} | null>(null);

export function MatchHistoryButton() {
  const { t } = useTranslation();
  const history = useContext(HistoryContext);
  if (!history) return null;
  return (
    <button
      type="button"
      onClick={history.open}
      className="tabletop-history-trigger"
      data-testid="match-history-open"
    >
      <History size={16} aria-hidden />
      {t('board.history.open')}
    </button>
  );
}

export function MatchRecentActivity() {
  const { t } = useTranslation();
  const history = useContext(HistoryContext);
  if (!history) return null;
  const { recent, open, nicknameOf } = history;
  return (
    <section className="tabletop-activity">
      <div className="tabletop-section-heading">
        <h2>{t('board.history.recent')}</h2>
        <button type="button" className="tabletop-reference-link" onClick={open}>
          {t('board.history.openAll')}
        </button>
      </div>
      {recent.length > 0 ? (
        <ol>
          {recent.map((event) => {
            const entry = describeHistoryEvent(event, nicknameOf, t);
            return (
              <li key={`${event.stateID}:${event.index}`}>
                {entry.text}
                {entry.dice.length > 0 && (
                  <span className="tabletop-activity-rolls">
                    {entry.dice
                      .map((row) => `${nicknameOf(row.player)} ${row.dice.join(' + ')}`)
                      .join(' · ')}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p>{t('board.history.empty')}</p>
      )}
    </section>
  );
}

export function MatchHistoryProvider({
  source,
  nicknameOf,
  children,
}: {
  source: MatchSource;
  nicknameOf: (id: string) => string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { loadHistory } = source;
  const [open, setOpen] = useState(false);
  const [batches, setBatches] = useState<readonly EventBatch[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'incomplete' | 'error'>('ready');
  const [limit, setLimit] = useState(100);
  const [retry, setRetry] = useState(0);
  useEffect(
    () => source.events.subscribe((batch) => setBatches((old) => mergePublicHistory(old, [batch]))),
    [source.events],
  );
  useEffect(() => {
    if (!open || !loadHistory) return;
    let active = true;
    void loadHistory().then(
      (history) => {
        if (!active) return;
        setBatches((old) => mergePublicHistory(history.batches, old));
        setStatus(history.complete ? 'ready' : 'incomplete');
      },
      () => {
        if (active) setStatus('error');
      },
    );
    return () => {
      active = false;
    };
  }, [open, loadHistory, retry]);
  const turns = useMemo(
    () => groupPublicHistory(batches.flatMap((batch) => batch.events)),
    [batches],
  );
  let remaining = limit;
  const visibleTurns = [];
  for (const turn of turns) {
    if (remaining <= 0) break;
    visibleTurns.push({ ...turn, events: turn.events.slice(0, remaining) });
    remaining -= Math.max(1, turn.events.length);
  }
  const history = useMemo(
    () => ({
      recent: [...batches]
        .reverse()
        .flatMap((batch) => batch.events)
        .filter((event) => LIVE_EVENT_KINDS.has(event.kind))
        .slice(0, 8),
      nicknameOf,
      open: () => {
        setLimit(100);
        setStatus(loadHistory ? 'loading' : 'ready');
        setOpen(true);
      },
    }),
    [batches, nicknameOf, loadHistory],
  );
  return (
    <HistoryContext.Provider value={history}>
      {children}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        blocking={false}
        className="tabletop-history-dialog"
        data-testid="match-history"
      >
        <header className="shrink-0 border-b border-line p-5 pr-12">
          <DialogTitle>{t('board.history.title')}</DialogTitle>
        </header>
        <div className="min-h-0 overflow-y-auto p-5" data-testid="match-history-scroll">
          {status === 'loading' && <p role="status">{t('board.history.loading')}</p>}
          {status === 'incomplete' && (
            <p className="mb-3 text-sm text-dim">{t('board.history.incomplete')}</p>
          )}
          {status === 'error' && (
            <button
              type="button"
              className="tabletop-secondary"
              onClick={() => {
                setStatus('loading');
                setRetry((n) => n + 1);
              }}
            >
              {t('board.history.retry')}
            </button>
          )}
          {turns.length === 0 && status === 'ready' && (
            <p className="text-sm text-dim">{t('board.history.noEvents')}</p>
          )}
          <div className="space-y-5">
            {visibleTurns.map(({ start, phases, events }) => {
              const title = start
                ? describeHistoryEvent(start, nicknameOf, t).text
                : t('board.history.unknownTurn');
              const phaseSummary = [
                ...new Set(phases.map((event) => describeHistoryEvent(event, nicknameOf, t).text)),
              ].join(' · ');
              return (
                <section key={start ? `${start.stateID}:${start.index}` : 'unknown'}>
                  <h3 className="border-b border-line pb-2 text-sm font-semibold text-foreground">
                    {title}
                  </h3>
                  {phaseSummary && <p className="mt-1 text-xs text-dim">{phaseSummary}</p>}
                  {events.length > 0 && (
                    <ol className="mt-2 space-y-3">
                      {events.map((event) => {
                        const entry = describeHistoryEvent(event, nicknameOf, t);
                        return (
                          <li key={`${event.stateID}:${event.index}`} className="text-sm">
                            <p>{entry.text}</p>
                            {entry.cards.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {entry.cards.map((card, i) => (
                                  <CardArt
                                    key={`${card}:${i}`}
                                    src={getCardImageUrl(card)}
                                    alt={getCardName(card)}
                                    trimBorder={false}
                                    className="h-20 w-auto rounded"
                                  />
                                ))}
                              </div>
                            )}
                            {entry.dice.map((row) => (
                              <p key={row.player} className="mt-2 font-mono">
                                {nicknameOf(row.player)} ·{' '}
                                {t('diceGate.points', {
                                  n: row.dice.join(t('diceGate.separator')),
                                })}
                              </p>
                            ))}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
          {(remaining < 0 || visibleTurns.length < turns.length) && (
            <button
              type="button"
              className="tabletop-secondary mt-4"
              onClick={() => setLimit((n) => n + 100)}
            >
              {t('board.history.older')}
            </button>
          )}
        </div>
      </Dialog>
    </HistoryContext.Provider>
  );
}
