// 本地人机对局来源：Worker 的创建、定时取状态与发 move 都收在这里

import type { MatchRuleSelection } from '@/lib/matchRules';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Comlink from 'comlink';
import type { MatchViewState, SeatInfo } from '@icgame/game-engine';
import type { RejectReason } from '@icgame/game-engine/runner';
import type { LocalMatchWorker } from '../workers/localMatch.worker';
import { LOCAL_HUMAN_SEAT } from '../workers/localSeat';
import { toLocalDeadline, monotonicNow } from '../lib/deadlineClock';
import { logger } from '../lib/logger';
import { withSelfAvatar } from '../lib/avatarSeed';
import { effectiveAvatarSeed } from '../hooks/useAvatar';
import { useIdentityStore } from '../stores/useIdentityStore';
import { NO_CHAT } from './chat';
import {
  createEventEmitter,
  NO_EVENTS,
  type EventBatch,
  type MatchHistorySnapshot,
} from './eventFeed';
import type { ConnectionState, MatchSource, MoveOutcome } from './matchSource';

/** 取状态的间隔（毫秒） */
export const LOCAL_POLL_INTERVAL_MS = 500;

/** 控制器依赖的 Worker 接口（Comlink 代理与测试里的假实现都满足） */
export interface LocalMatchApi {
  getState(): Promise<unknown>;
  makeMove(
    move: string,
    args: unknown[],
  ): Promise<{ ok: true } | { ok: false; reason: RejectReason } | null>;
  /** stateID 之后各步的事件（已按本人座位裁剪）；没有这个接口就不推事件 */
  getEvents?(sinceStateID: number): Promise<EventBatch[]>;
  getHistory?(): Promise<MatchHistorySnapshot>;
  endMatch?(): Promise<void>;
}

export interface LocalSourceController {
  getSnapshot(): MatchSource;
  /** 重新取一次状态；失败时保留旧快照 */
  refresh(): Promise<void>;
  /** 记录建局失败 */
  fail(message: string): void;
  subscribe(listener: () => void): () => void;
}

/** 从视图里读玩家昵称；视图里没有就退回座位号 */
function nicknameIn(view: MatchViewState, seat: string): string {
  const players = (view.G as { players?: Record<string, { nickname?: unknown }> } | null)?.players;
  const nick = players?.[seat]?.nickname;
  return typeof nick === 'string' && nick ? nick : seat;
}

/** 本地来源的座位表：除本人外都是 Bot，都在线 */
function buildSeats(view: MatchViewState): SeatInfo[] {
  return view.ctx.playOrder.map((seat) => ({
    seat,
    nickname: nicknameIn(view, seat),
    isBot: seat !== LOCAL_HUMAN_SEAT,
    connected: true,
    takenOver: false,
  }));
}

/** 与 React 无关的来源控制器，便于直接测试 */
export function createLocalSourceController(api: LocalMatchApi): LocalSourceController {
  const listeners = new Set<() => void>();
  let view: MatchViewState | null = null;
  let drawDeadlineAt: number | null = null;
  let seats: SeatInfo[] = [];
  let connection: ConnectionState = 'connecting';
  let error: string | null = null;
  let snapshot: MatchSource;
  const events = createEventEmitter();
  const loadHistory = () => api.getHistory?.() ?? Promise.resolve({ batches: [], complete: false });
  /** 已推过事件的版本号；第一次取到状态时才定下来（之前的事件不补播） */
  let eventCursor: number | null = null;
  /** 轮询与出牌后的刷新排队执行，同一批事件不会推两次 */
  let pending: Promise<void> = Promise.resolve();

  const notify = (): void => {
    snapshot = build();
    listeners.forEach((l) => l());
  };

  const pullEvents = async (state: MatchViewState): Promise<void> => {
    // 重开了一局，版本号从头算：游标跟着回退
    if (eventCursor === null || state.stateID < eventCursor) {
      eventCursor = state.stateID;
      return;
    }
    const batches = api.getEvents ? await api.getEvents(eventCursor) : [];
    let cursor = Math.max(eventCursor, state.stateID);
    for (const batch of batches) {
      if (batch.stateID <= eventCursor || batch.stateID > state.stateID) continue;
      events.emit(batch);
      cursor = Math.max(cursor, batch.stateID);
    }
    eventCursor = cursor;
  };

  const pull = async (): Promise<void> => {
    try {
      const state = (await api.getState()) as
        | (MatchViewState & { drawDeadlineAt?: number | null })
        | null;
      if (state === null) return;
      view = state;
      drawDeadlineAt = toLocalDeadline(
        state.drawDeadlineAt ?? null,
        undefined,
        monotonicNow(),
        Date.now(),
      );
      seats = buildSeats(state);
      connection = 'connected';
      await pullEvents(state);
      notify();
    } catch {
      /* worker 可能已关闭 */
    }
  };

  const refresh = (): Promise<void> => {
    pending = pending.then(pull);
    return pending;
  };

  const makeMove = async (move: string, args: unknown[] = []): Promise<MoveOutcome> => {
    const result = await api.makeMove(move, args);
    await refresh();
    if (result === null) return { ok: false, code: 'not_ready' };
    return result.ok ? { ok: true } : { ok: false, code: result.reason };
  };

  function build(): MatchSource {
    return {
      kind: 'local',
      view,
      seat: view === null ? null : LOCAL_HUMAN_SEAT,
      seats,
      deadlineAt: drawDeadlineAt,
      connection,
      storageDegraded: false,
      error,
      selfTakenOver: false,
      chat: NO_CHAT,
      report: null,
      events,
      loadHistory,
      endMatch: () => api.endMatch?.() ?? Promise.resolve(),
      makeMove,
      resume: () => {},
    };
  }
  snapshot = build();

  return {
    getSnapshot: () => snapshot,
    refresh,
    fail(message) {
      error = message;
      connection = 'failed';
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface UseLocalMatchSourceOptions extends Partial<MatchRuleSelection> {
  playerCount: number;
  matchId?: string;
  /** 递增后丢弃当前对局，重新建一局 */
  restartKey?: number;
  /** 把这局存档到本机（/local 页开；好友房的本地模式不开） */
  persist?: boolean;
  /** 优先从存档恢复这局；存档不可用时开新局并回调 onResumeFallback */
  resume?: boolean;
  /** 要求恢复但存档不可用，已开了新局 */
  onResumeFallback?: () => void;
  /** 固定种子（端到端与走查用）；不给就每局随机 */
  seed?: string;
  /** Bot 是否在出牌阶段打行动牌，缺省是 */
  botPlaysCards?: boolean;
  /** Bot 每一步的最小间隔（毫秒）；不给按 Worker 的缺省节奏 */
  botStepMs?: number;
}

/** 起一个本机 Worker 跑人机对局，返回对局来源 */
export function useLocalMatchSource({
  playerCount,
  matchId,
  restartKey = 0,
  persist = false,
  resume = false,
  onResumeFallback,
  seed,
  botPlaysCards,
  botStepMs,
  exCardsEnabled,
  expansionEnabled,
}: UseLocalMatchSourceOptions): MatchSource {
  const [source, setSource] = useState<MatchSource | null>(null);
  const fallbackRef = useRef(onResumeFallback);
  useEffect(() => {
    fallbackRef.current = onResumeFallback;
  }, [onResumeFallback]);

  useEffect(() => {
    const worker = new Worker(new URL('../workers/localMatch.worker.ts', import.meta.url), {
      type: 'module',
    });
    const api = Comlink.wrap<LocalMatchWorker>(worker);
    const controller = createLocalSourceController(api);
    const off = controller.subscribe(() => setSource(controller.getSnapshot()));

    void api
      .createLocalMatch(playerCount, matchId, {
        persist,
        resume,
        seed,
        botPlaysCards,
        botStepMs,
        exCardsEnabled,
        expansionEnabled,
      })
      .then((result) => {
        if (result.fellBack) {
          logger.warn('game', 'saved match unavailable, started a new one');
          fallbackRef.current?.();
        }
        return controller.refresh();
      })
      .catch((e) => {
        logger.error('game', 'createLocalMatch failed', e);
        controller.fail((e as Error).message);
      });
    const poll = setInterval(() => void controller.refresh(), LOCAL_POLL_INTERVAL_MS);

    return () => {
      clearInterval(poll);
      off();
      worker.terminate();
    };
  }, [
    playerCount,
    matchId,
    restartKey,
    persist,
    resume,
    seed,
    botPlaysCards,
    botStepMs,
    exCardsEnabled,
    expansionEnabled,
  ]);

  // 本地来源的座位表没有账号信息：本人座位用身份里的头像，其余座位由界面按座位推导
  const identityAvatar = useIdentityStore((s) =>
    effectiveAvatarSeed(s.avatarSeed, s.playerId, s.nickname),
  );
  const current = source ?? IDLE_SOURCE;
  return useMemo(() => {
    const seats = withSelfAvatar(current.seats, current.seat, identityAvatar);
    return seats === current.seats ? current : { ...current, seats };
  }, [current, identityAvatar]);
}

/** 首次渲染、Worker 还没建好时的占位来源 */
const IDLE_SOURCE: MatchSource = {
  kind: 'local',
  view: null,
  seat: null,
  seats: [],
  deadlineAt: null,
  connection: 'idle',
  storageDegraded: false,
  error: null,
  selfTakenOver: false,
  chat: NO_CHAT,
  report: null,
  events: NO_EVENTS,
  makeMove: async () => ({ ok: false, code: 'not_ready' }),
  resume: () => {},
};
