// 终局保留牌桌，按需打开结算、返回入口与举报。

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Film, RotateCcw, Trophy } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useSoundEffect } from '../../../hooks/useSoundEffect';
import { api, ApiRequestError } from '../../../lib/api';
import { useIdentityStore } from '../../../stores/useIdentityStore';
import type { ReportModel } from '../controllerTypes';
import { Dialog, DialogTitle } from '../../ui/dialog';
import { OutcomeReport } from './OutcomeReport';

/** 放在布局切换点之外，横竖屏切换和打开结算弹层都沿用同一次终局。 */
export function MatchOutcomeSound({ viewerWon }: { viewerWon: boolean | null }) {
  const played = useRef(false);
  const play = useSoundEffect();
  useEffect(() => {
    if (viewerWon === null || played.current) return;
    played.current = true;
    play(viewerWon ? 'victory' : 'defeat');
  }, [viewerWon, play]);
  return null;
}

interface MatchOutcomeProps {
  readonly winner: string;
  readonly winReason: string | null;
  /** 联机对局回大厅，本地对局再来一局 */
  readonly isRemote: boolean;
  readonly onRestart?: () => void;
  /** 局后举报；本地人机对局与没有真人对手时为 null */
  readonly report?: ReportModel | null;
}

export function MatchOutcome({
  winner,
  winReason,
  isRemote,
  onRestart,
  report = null,
}: MatchOutcomeProps) {
  const { t } = useTranslation();
  const { matchId } = useParams();
  const [search] = useSearchParams();
  const roomCode = search.get('code');
  const [open, setOpen] = useState(false);
  const playerId = useIdentityStore((state) => state.playerId);
  const { data: settlement } = useQuery({
    queryKey: ['match-settlement', matchId, playerId],
    queryFn: ({ signal }) =>
      api.get<{
        endedAt: string | null;
        score: number | null;
        players: Array<{ seat: number; nickname: string; isMvp?: boolean }>;
      }>(`/matches/${encodeURIComponent(matchId!)}`, { signal, cache: 'no-store' }),
    enabled: open && isRemote && Boolean(matchId && playerId),
    refetchInterval: ({ state }) => {
      if (!open || state.data?.endedAt) return false;
      const error = state.error;
      if (
        error instanceof ApiRequestError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 404
      ) {
        return false;
      }
      return 2000;
    },
  });
  const mvps = settlement?.players.filter((player) => player.isMvp) ?? [];
  const title = winner === 'thief' ? t('localMatch.thiefWins') : t('localMatch.masterWins');
  return (
    <>
      <div className="tabletop-outcome" data-testid="winner-banner" role="status">
        <div>
          <strong>{title}</strong>
          <p>终局牌桌保留，可继续翻看金库。</p>
        </div>
        <button type="button" onClick={() => setOpen(true)}>
          查看结算
        </button>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        blocking={false}
        aria-label={t('outcome.aria')}
        className="tabletop-outcome-dialog"
      >
        <Trophy className="size-8 text-acc" aria-hidden />
        <DialogTitle>{title}</DialogTitle>
        {winReason && (
          <p className="mt-3 text-sm text-dim" data-testid="win-reason">
            {t(`localMatch.winReason.${winReason}`, { defaultValue: winReason })}
          </p>
        )}
        {settlement?.score != null && (
          <p className="mt-4 text-sm" data-testid="match-score">
            {t('outcome.score', { score: settlement.score })}
          </p>
        )}
        {mvps.length > 0 && (
          <div className="mt-4 text-sm" data-testid="match-mvps">
            <h3 className="font-semibold">{t('outcome.mvp')}</h3>
            <p className="mt-1 text-dim">
              {new Intl.ListFormat().format(mvps.map((player) => player.nickname))}
            </p>
          </div>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          {isRemote && roomCode && (
            <Link
              to={`/room/${encodeURIComponent(roomCode)}`}
              state={{ settledMatchId: matchId }}
              className="tabletop-primary inline-flex items-center gap-2"
            >
              {t('series.returnToRoom')}
            </Link>
          )}
          <button
            type="button"
            onClick={onRestart}
            data-testid="restart-button"
            className="tabletop-primary inline-flex items-center gap-2"
          >
            <RotateCcw size={16} aria-hidden />
            {isRemote
              ? t('match.back_to_lobby', { defaultValue: '返回大厅' })
              : t('localMatch.restart')}
          </button>
          {isRemote && matchId && (
            <Link
              to={`/replay/${encodeURIComponent(matchId)}`}
              className="tabletop-secondary inline-flex items-center gap-2"
            >
              <Film size={16} aria-hidden />
              {t('replay.open')}
            </Link>
          )}
        </div>
        {report && <OutcomeReport report={report} />}
      </Dialog>
    </>
  );
}
