// LocalMatch · 人机对战页面
//
// 交互流：
//   0. 进入页面先看本机有没有未结束的存档：有就问「继续上一局 / 开新局」
//   1. 选择人数 → 开始
//   2. LocalMatchRuntime 创建 Worker、驱动对局（并把进度存到本机），渲染棋盘 + 角色信息 + 主动技能面板
//   3. 再来一局 → 回到人数选择

import { MATCH_MIN_PLAYERS } from '@icgame/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ChevronDown, History, Play, Plus, RotateCcw, Users } from 'lucide-react';
import { cn } from '../../lib/utils';
import { formatSavedAt } from '../../lib/formatSavedAt';
import { readFixedSeed } from '../../lib/fixedSeed';
import { readBotCardPlay, readBotStepMs } from '../../lib/botCardPlay';
import { readLocalSaveMeta } from '../../lib/localSaveAccess';
import type { LocalSaveMeta } from '../../lib/localMatchSave';
import { logger } from '../../lib/logger';
import { toast } from '../../lib/toast';
import { LocalMatchRuntime } from '../../components/LocalMatchRuntime';
import { Button, buttonVariants } from '@/components/ui/button';
import { MatchRuleOptions } from '@/components/MatchRuleOptions';
import { DEFAULT_MATCH_RULES, PLAYER_COUNT_OPTIONS } from '@/lib/matchRules';

type SavedPrompt = { kind: 'prompt'; meta: LocalSaveMeta; savedAtLabel: string };

type Stage =
  | { kind: 'checking' }
  | SavedPrompt
  | { kind: 'select'; saved?: SavedPrompt }
  | { kind: 'playing'; resume: boolean };

export default function LocalMatch() {
  const { t, i18n } = useTranslation();
  const [playerCount, setPlayerCount] = useState<number>(MATCH_MIN_PLAYERS);
  const [rules, setRules] = useState(DEFAULT_MATCH_RULES);
  const [stage, setStage] = useState<Stage>({ kind: 'checking' });
  // `/local?seed=...`：固定种子，端到端与走查用（本地单机局，无信息优势问题）
  const [search] = useSearchParams();
  const fixedSeed = readFixedSeed(search);
  // `/local?botplay=off`：Bot 不在出牌阶段打牌，端到端需要安静 Bot 时用
  const botPlaysCards = readBotCardPlay(search);
  // `/local?botpace=fast`：Bot 不等节奏，端到端用
  const botStepMs = readBotStepMs(search);

  // 进入页面时看一眼有没有未结束的存档
  useEffect(() => {
    let live = true;
    void readLocalSaveMeta()
      .then((meta) => {
        if (!live) return;
        if (meta) {
          logger.flow('game', 'unfinished local match found', {
            playerCount: meta.playerCount,
            turn: meta.turn,
          });
          setStage({
            kind: 'prompt',
            meta,
            savedAtLabel: formatSavedAt(meta.savedAt, Date.now(), i18n.language),
          });
        } else {
          setStage({ kind: 'select' });
        }
      })
      .catch((err: unknown) => {
        logger.warn('game', 'reading local save failed', err);
        if (live) setStage({ kind: 'select' });
      });
    return () => {
      live = false;
    };
  }, [i18n]);

  const handleContinue = useCallback((meta: LocalSaveMeta) => {
    logger.flow('game', 'continue saved local match', { playerCount: meta.playerCount });
    setPlayerCount(meta.playerCount);
    setStage({ kind: 'playing', resume: true });
  }, []);

  const handleRestart = useCallback(() => {
    setStage({ kind: 'select' });
  }, []);

  const handleResumeFallback = useCallback(() => {
    toast.warn(t('localMatch.resumeFailed'));
  }, [t]);

  if (stage.kind === 'checking') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background text-dim">
        {t('common.loading')}
      </div>
    );
  }

  const homeLink = (
    <Link to="/" className={cn(buttonVariants({ variant: 'link' }), 'mt-2 min-h-11 text-dim')}>
      <ArrowLeft aria-hidden="true" />
      {t('error.home')}
    </Link>
  );

  // === 有未结束的存档：继续还是开新局 ===
  if (stage.kind === 'prompt') {
    const { meta } = stage;
    return (
      <div
        className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-foreground"
        data-testid="local-resume-prompt"
      >
        <h1 className="mb-2 flex items-center text-2xl font-bold">
          <History className="mr-2 inline-block h-6 w-6" />
          {t('localMatch.resumeTitle')}
        </h1>
        <p className="mb-6 text-center text-sm text-dim" data-testid="local-resume-summary">
          {t('localMatch.resumeSummary', {
            count: meta.playerCount,
            turn: meta.turn,
            time: stage.savedAtLabel,
          })}
        </p>
        <div className="flex w-full max-w-xs flex-col gap-3">
          <Button
            type="button"
            onClick={() => handleContinue(meta)}
            className="h-11 gap-2 px-4 font-bold"
            data-testid="local-resume-continue"
          >
            <RotateCcw size={16} />
            {t('localMatch.resumeContinue')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setStage({ kind: 'select', saved: stage })}
            className="h-11 gap-2 border-line-strong px-4 font-bold"
            data-testid="local-resume-new"
          >
            <Plus size={16} />
            {t('localMatch.resumeNew')}
          </Button>
        </div>
        {homeLink}
      </div>
    );
  }

  // === 游戏未开始：人数选择界面 ===
  if (stage.kind === 'select') {
    const { saved } = stage;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-background p-6 text-foreground">
        <h1 className="mb-6 text-2xl font-bold">
          <Users className="mr-2 inline-block h-6 w-6" />
          {t('localMatch.title', { defaultValue: '人机对战' })}
        </h1>

        <fieldset className="mb-3 w-full max-w-md">
          <legend className="mb-2 w-full text-center text-sm text-dim">
            {t('localMatch.playerCount', { defaultValue: '玩家人数' })}
          </legend>
          <div className="mx-auto flex max-w-60 flex-wrap justify-center gap-2 sm:max-w-none">
            {PLAYER_COUNT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPlayerCount(n)}
                aria-pressed={playerCount === n}
                className={cn(
                  'flex h-11 w-11 items-center justify-center rounded-full border text-sm font-medium transition-colors',
                  playerCount === n
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-muted text-muted-foreground hover:bg-muted/70',
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </fieldset>

        <p className="mb-4 text-xs text-muted-foreground">
          {t('localMatch.humanPlusBot', {
            count: playerCount - 1,
            defaultValue: `你 + ${playerCount - 1} 个 AI`,
          })}
        </p>

        <details className="group mb-4 w-full max-w-xs rounded-md border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-3 text-sm font-medium focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            {t('matchRules.title')}
            <ChevronDown className="size-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="border-t border-line px-3">
            <MatchRuleOptions value={rules} onChange={setRules} />
          </div>
        </details>

        <button
          type="button"
          onClick={() => setStage({ kind: 'playing', resume: false })}
          className="flex min-h-11 items-center gap-2 rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 active:scale-95"
        >
          <Play className="h-4 w-4" />
          {t('localMatch.start', { defaultValue: '开始游戏' })}
        </button>
        {saved && (
          <Button variant="outline" className="mt-3 min-h-11" onClick={() => setStage(saved)}>
            <RotateCcw aria-hidden="true" />
            {t('localMatch.backToSaved')}
          </Button>
        )}
        {homeLink}
      </div>
    );
  }

  // === 游戏中：交给 LocalMatchRuntime（含角色信息 + 主动技能面板） ===
  return (
    <LocalMatchRuntime
      playerCount={playerCount}
      {...rules}
      onRestart={handleRestart}
      persist
      resume={stage.resume}
      seed={fixedSeed}
      botPlaysCards={botPlaysCards}
      botStepMs={botStepMs}
      onResumeFallback={handleResumeFallback}
    />
  );
}
