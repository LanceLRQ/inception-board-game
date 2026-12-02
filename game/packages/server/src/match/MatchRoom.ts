// 对局房间：一局对局在服务端内存里的串行执行器
//
// 所有改变状态的操作（玩家提交、Bot 自动步、超时代发）排进同一条 Promise 链，
// 前一个完全结束（含快照写入与归档回调）后下一个才开始。
// 房间不认识账号、连接、Redis 与数据库，这些都通过 RoomDeps 注入。

import type { SetupState } from '@icgame/game-engine/setup';
import {
  applyMove,
  type GameDef,
  type MatchEvent,
  type MatchState,
  type MoveRequest,
  type RejectReason,
} from '@icgame/game-engine/runner';
import { logger } from '../infra/logger.js';
import { REPUTATION_TIMEOUT_THRESHOLD } from '../services/ReputationService.js';
import {
  planNext,
  responseWindowDuration,
  timeoutAction,
  type TimingConfig,
} from './scheduling.js';

export interface RoomSeat {
  seat: string;
  /** 账号 id，房间只原样保存 */
  playerId: string | null;
  nickname: string;
  isBot: boolean;
  /** 真人已弃局，由 Bot 永久接管，账号归属仍保留供归档。 */
  departed?: boolean;
  /** 快速匹配中累计的本人回合超时次数，达到扣分门槛后停止累计。 */
  turnTimeouts?: number;
  /** 像素头像种子：建局时取自房间成员，公开信息 */
  avatarSeed?: string;
}

export interface StepOutput {
  state: MatchState<SetupState>;
  /** 完整事件，未裁剪 */
  events: MatchEvent[];
  request: MoveRequest;
  source: 'player' | 'bot' | 'timeout';
  deadlineAt: number | null;
}

export interface RoomDeps {
  game: GameDef<SetupState>;
  /** 写快照；返回 'conflict' 表示版本对不上 */
  persist(
    state: MatchState<SetupState>,
    expectedStateID: number,
    seats?: readonly RoomSeat[],
  ): Promise<'ok' | 'conflict'>;
  /** 一步被接受并写完快照后调用；它抛错不影响对局 */
  onStep(output: StepOutput): void | Promise<void>;
  onGameOver(state: MatchState<SetupState>): void | Promise<void>;
  /** 某个真人座位此刻是否由 Bot 接管 */
  isTakenOver(seat: string): boolean;
  /** 终局时核对仍然离线且已经超过硬截止的匹配座位。 */
  isAbandoned?(seat: string): boolean;
  /**
   * 真人座位有了一步被接受的行动：本人提交（player）或被超时代发（timeout）。
   * 在这一步之后的排程之前调用，回调里把座位转为托管，排程就按托管算；它抛错不影响对局。
   */
  onSeatActivity?(seat: string, kind: 'player' | 'timeout'): void;
  /**
   * 读取库里已存的版本号，没有快照返回 null。
   * 写入重试时用来分辨「写成功但应答丢了」与真正的版本冲突。
   */
  loadStoredVersion?(): Promise<number | null>;
  /** 写快照遇到真正的版本冲突、房间自行关闭时调用一次；它抛错不影响关闭 */
  onFatal?(reason: 'persist_conflict'): void;
  /** 存储在「不可用」与「正常」之间切换时各通知一次；它抛错不影响对局 */
  onStorageHealth?(healthy: boolean): void;
  timing: TimingConfig;
  timers: {
    setTimeout(cb: () => void, ms: number): unknown;
    clearTimeout(h: unknown): void;
    now(): number;
  };
}

export type SubmitResult =
  | { ok: true; stateID: number }
  | {
      ok: false;
      code:
        | 'duplicate_intent'
        | 'stale_state'
        | 'match_over'
        | 'not_in_match'
        | 'internal_error'
        | RejectReason;
    };

/** 幂等表容量 */
const INTENT_CAPACITY = 256;
/** 自动步连续被拒、或截止到点连续取不到动作的上限 */
const MAX_AUTO_FAILURES = 3;
/** 一步内写快照失败后的快速重试间隔；用尽仍失败才算这一步失败 */
const PERSIST_RETRY_DELAYS_MS = [100, 400] as const;
/** 存储不可用期间自动步的退避：起点、上限（每次翻倍） */
const STORAGE_BACKOFF_START_MS = 1_000;
const STORAGE_BACKOFF_MAX_MS = 30_000;

/**
 * 一步被接受后，算作这个座位的哪种活动；不算则为 null。
 * 超时代发只在座位自己的回合内才算挂机：回合外的应答有些还没有操作界面，
 * 真人只能等服务端代为处理，把它算进去会让正常在玩的人被托管。
 */
export function seatActivityKind(
  source: StepOutput['source'],
  seat: string,
  turnOwner: string,
): 'player' | 'timeout' | null {
  if (source === 'player') return 'player';
  if (source === 'timeout' && seat === turnOwner) return 'timeout';
  return null;
}

export class MatchRoom {
  readonly matchID: string;
  readonly mode?: 'matchmaking';

  private state: MatchState<SetupState>;
  private seatList: readonly RoomSeat[];
  private readonly deps: RoomDeps;

  private tail: Promise<void> = Promise.resolve();
  private started = false;
  private closed = false;
  private over = false;

  private timer: unknown = null;
  private deadline: number | null = null;
  /**
   * 最近一次挂截止计时时的局面版本与截止时间。计时器换成 Bot 的短延迟后它仍然保留：
   * 座位在同一局面下从托管回到真人时沿用它，不重新给一整段时限。
   */
  private stateDeadline: { stateID: number; at: number } | null = null;
  /** 当前掷骰闸门的编号与打开时刻：闸门的时限从打开起算，名单里的人共用 */
  private diceGate: { id: number; openedAt: number } | null = null;
  /** 响应时窗口会被复制，但本次出牌的响应名单保持同一引用。 */
  private responseWindow: { responders: readonly string[]; openedAt: number; at: number } | null =
    null;
  /** 每次重新排程加 1，已入队但过期的计时任务据此丢弃 */
  private generation = 0;
  private autoRejects = 0;
  private timeoutMisses = 0;
  /** 快照存储当前是否不可用；不可用期间自动步不计入失败上限，改按退避重试 */
  private storageUnhealthy = false;
  private storageBackoffMs = STORAGE_BACKOFF_START_MS;
  /** 当前挂着的计时器是存储退避计时器；普通的截止 / 自动步计时器不置位 */
  private storageRetryPending = false;

  /** `${座位}:${intentId}` → 结果，按插入顺序先进先出 */
  private readonly intents = new Map<string, SubmitResult>();

  constructor(
    matchID: string,
    seats: readonly RoomSeat[],
    initial: MatchState<SetupState>,
    deps: RoomDeps,
    mode?: 'matchmaking',
  ) {
    this.matchID = matchID;
    this.mode = mode;
    this.seatList = seats;
    this.state = initial;
    this.deps = deps;
  }

  start(): void {
    if (this.started || this.closed) return;
    this.started = true;
    logger.info({ matchID: this.matchID, stateID: this.state.stateID }, 'room scheduling started');
    this.schedule();
  }

  submit(
    seat: string,
    input: { move: string; args: unknown[]; intentId: string; stateID?: number },
  ): Promise<SubmitResult> {
    const receivedAt = this.now();
    return this.enqueue(async () => {
      if (this.closed || this.over) return { ok: false, code: 'match_over' };
      if (this.seatList.some((s) => s.seat === seat && s.departed)) {
        return { ok: false, code: 'not_in_match' };
      }

      const intentKey = `${seat}:${input.intentId}`;
      const known = this.intents.get(intentKey);
      if (known !== undefined) return known;

      if (input.stateID !== undefined && input.stateID !== this.state.stateID) {
        return { ok: false, code: 'stale_state' };
      }

      // 到达房间时已超时的请求不能插入随后逐步落盘的放弃之间。
      if (
        this.responseWindow &&
        !this.state.G.pendingSaturnDecree &&
        receivedAt >= this.responseWindow.at
      ) {
        return { ok: false, code: 'not_active' };
      }
      const request: MoveRequest = { playerID: seat, move: input.move, args: input.args };
      const outcome = await this.step(request, 'player');
      this.remember(intentKey, outcome);
      return outcome;
    });
  }

  /**
   * 接管状态或在线状态变了，重新排程。
   * 已挂着的计时器与新计划同类时不重挂：连接的建立与断开不能把已经走掉的等待时间清零。
   * 内部异常只记日志，不向调用方（连接监听器）传播。
   */
  reschedule(): void {
    if (!this.started || this.closed) return;
    this.autoRejects = 0;
    try {
      this.schedule(true);
    } catch (err) {
      logger.error(
        { matchID: this.matchID, stateID: this.state.stateID, err },
        'reschedule failed',
      );
    }
  }

  current(): MatchState<SetupState> {
    return this.state;
  }

  deadlineAt(): number | null {
    return this.state.G.pendingSaturnDecree
      ? this.deadline
      : (this.responseWindow?.at ?? this.deadline);
  }

  /** 当前时刻（毫秒），与截止时间同一个时钟；计算「距截止还剩多久」时用 */
  now(): number {
    return this.deps.timers.now();
  }

  /** 快照存储此刻是否可用（供新连接建立时补发提示） */
  isStorageHealthy(): boolean {
    return !this.storageUnhealthy;
  }

  seats(): readonly RoomSeat[] {
    return this.seatList;
  }

  /** 与玩家行动串行写入退出标记，保存成功后才交给 Bot。 */
  leaveSeat(seat: string): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.closed || this.over || this.seatList.some((s) => s.seat === seat && s.departed)) {
        return false;
      }
      const next = this.seatList.map((s) => (s.seat === seat ? { ...s, departed: true } : s));
      const saved = await this.persistWithRetry(this.state, this.state.stateID, next);
      if (saved !== 'ok') throw new Error('退出时对局版本已变化，请重试');
      this.seatList = next;
      return true;
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.responseWindow = null;
    this.clearTimer();
    logger.info({ matchID: this.matchID, stateID: this.state.stateID }, 'room closed');
  }

  /** 因快照版本冲突而关闭：先关，再通知一次 */
  private fatal(reason: 'persist_conflict'): void {
    const alreadyClosed = this.closed;
    this.close();
    if (alreadyClosed) return;
    try {
      this.deps.onFatal?.(reason);
    } catch (err) {
      logger.error({ matchID: this.matchID, err }, 'onFatal failed');
    }
  }

  /** 仅供测试：等队列（含排程之后新入队的任务）全部跑完 */
  async idle(): Promise<void> {
    let seen: Promise<void>;
    do {
      seen = this.tail;
      await seen;
    } while (seen !== this.tail);
  }

  // ---------------------------------------------------------------------------

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(job);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private humanSeats(): string[] {
    return this.seatList
      .filter((s) => !s.isBot && !s.departed && !this.deps.isTakenOver(s.seat))
      .map((s) => s.seat);
  }

  /** Bot 与主动退出的席位按策略出牌；暂时托管的真人仍只代发基础行动。 */
  private botSeats(): string[] {
    return this.seatList.filter((s) => s.isBot || s.departed).map((s) => s.seat);
  }

  /** 当前掷骰闸门开了多久；换了一道闸门就从现在重新记 */
  private diceElapsedMs(): number {
    const gate = this.state.G.pendingDiceRoll;
    if (!gate) {
      this.diceGate = null;
      return 0;
    }
    const now = this.deps.timers.now();
    if (this.diceGate?.id !== gate.id) this.diceGate = { id: gate.id, openedAt: now };
    return now - this.diceGate.openedAt;
  }

  private nextSchedule() {
    const window = this.state.G.pendingResponseWindow;
    const now = this.now();
    if (!window) {
      this.responseWindow = null;
    } else if (this.responseWindow?.responders !== window.responders) {
      this.responseWindow = {
        responders: window.responders,
        openedAt: now,
        at: now + responseWindowDuration(window.timeoutMs, this.deps.timing),
      };
    }
    return planNext(
      this.state,
      this.humanSeats(),
      this.deps.timing,
      this.botSeats(),
      this.diceElapsedMs(),
      this.responseWindow ? now - this.responseWindow.openedAt : 0,
    );
  }

  private clearTimer(): void {
    this.generation += 1;
    this.storageRetryPending = false;
    if (this.timer !== null) {
      this.deps.timers.clearTimeout(this.timer);
      this.timer = null;
    }
    this.deadline = null;
  }

  private remember(intentId: string, result: SubmitResult): void {
    // internal_error 是存储写入失败，这一步并没有生效：记住它会让存储恢复后的重试拿到旧的失败结果
    if (
      !result.ok &&
      (result.code === 'stale_state' ||
        result.code === 'match_over' ||
        result.code === 'internal_error')
    ) {
      return;
    }
    this.intents.set(intentId, result);
    if (this.intents.size > INTENT_CAPACITY) {
      const oldest = this.intents.keys().next().value;
      if (oldest !== undefined) this.intents.delete(oldest);
    }
  }

  /**
   * 按当前状态挂一个计时器（自动行动的短延迟或截止）。
   * keepExisting 为真时，与已挂计时器同类的计划沿用原计时器：
   * 截止只会提前、不会推后；自动步的延迟不重新计时。
   * 同一局面下此前挂过截止的（中途换成过自动步的短延迟也算），新截止不晚于那一次。
   */
  private schedule(keepExisting = false): void {
    if (this.closed || this.over || this.autoRejects >= MAX_AUTO_FAILURES) {
      this.clearTimer();
      return;
    }

    // 已挂着存储退避计时器：座位状态变化不能把它换成短延迟，否则会绕过退避。
    // 只认退避计时器；存储不可用期间挂着的普通截止计时器照常允许被提前
    if (keepExisting && this.storageRetryPending && this.timer !== null) return;

    const plan = this.nextSchedule();
    if (
      plan.kind === 'none' ||
      (plan.kind === 'deadline' && this.timeoutMisses >= MAX_AUTO_FAILURES)
    ) {
      this.clearTimer();
      return;
    }

    const { timers } = this.deps;
    let delayMs = plan.delayMs;
    if (keepExisting) {
      if (plan.kind === 'auto' && this.timer !== null && this.deadline === null) return;
      const prior = this.stateDeadline;
      if (plan.kind === 'deadline' && prior !== null && prior.stateID === this.state.stateID) {
        const target = Math.min(prior.at, timers.now() + plan.delayMs);
        if (this.timer !== null && this.deadline !== null && target >= this.deadline) return;
        delayMs = Math.max(0, target - timers.now());
      }
    }

    this.clearTimer();
    const gen = this.generation;
    if (plan.kind === 'deadline') {
      this.deadline = timers.now() + delayMs;
      this.stateDeadline = { stateID: this.state.stateID, at: this.deadline };
      if (this.responseWindow && delayMs === 0) {
        // 同一窗口已到期：仍走串行的单步落盘与广播，下一位无需再挂计时器。
        void this.enqueue(() => this.runTimeout(gen));
        return;
      }
    }
    this.timer = timers.setTimeout(() => {
      this.timer = null;
      void this.enqueue(() => (plan.kind === 'auto' ? this.runAuto(gen) : this.runTimeout(gen)));
    }, delayMs);
  }

  private async runAuto(gen: number): Promise<void> {
    if (gen !== this.generation || this.closed || this.over) return;
    try {
      const plan = this.nextSchedule();
      if (plan.kind !== 'auto') {
        this.schedule();
        return;
      }
      const { action } = plan;
      logger.debug(
        { matchID: this.matchID, seat: action.playerID, move: action.move, why: action.why },
        'bot decided',
      );
      const outcome = await this.step(
        { playerID: action.playerID, move: action.move, args: action.args },
        'bot',
      );
      this.afterAutomatic(outcome, 'auto');
    } catch (err) {
      logger.error(
        { matchID: this.matchID, stateID: this.state.stateID, err },
        'automatic move threw',
      );
      this.countAutoFailure('auto', 'exception');
    }
  }

  private async runTimeout(gen: number): Promise<void> {
    if (gen !== this.generation || this.closed || this.over) return;
    try {
      const action = timeoutAction(this.state);
      if (action === null) {
        this.timeoutMisses += 1;
        if (this.timeoutMisses >= MAX_AUTO_FAILURES) {
          logger.error({ matchID: this.matchID }, 'deadline fired but no action, giving up');
        } else {
          logger.warn({ matchID: this.matchID }, 'deadline fired but no action available');
        }
        this.schedule();
        return;
      }
      logger.info(
        { matchID: this.matchID, seat: action.playerID, move: action.move },
        'deadline reached, acting on behalf',
      );
      const outcome = await this.step(
        { playerID: action.playerID, move: action.move, args: action.args },
        'timeout',
      );
      this.afterAutomatic(outcome, 'timeout');
    } catch (err) {
      logger.error(
        { matchID: this.matchID, stateID: this.state.stateID, err },
        'deadline move threw',
      );
      this.countAutoFailure('timeout', 'exception');
    }
  }

  /** 自动步被拒时累计次数；达到上限后停止排程 */
  private afterAutomatic(outcome: SubmitResult, kind: 'auto' | 'timeout'): void {
    if (outcome.ok || this.closed || this.over) return;
    if (outcome.code === 'internal_error') {
      // 房间还开着说明是存储写入失败：不计入失败上限，按退避继续重试
      if (this.storageUnhealthy) this.scheduleStorageRetry(kind);
      return;
    }
    this.countAutoFailure(kind, outcome.code);
  }

  /** 存储不可用时重新排一次同类自动步，间隔 1 秒起每次翻倍、上限 30 秒 */
  private scheduleStorageRetry(kind: 'auto' | 'timeout'): void {
    this.clearTimer();
    const delayMs = this.storageBackoffMs;
    this.storageBackoffMs = Math.min(this.storageBackoffMs * 2, STORAGE_BACKOFF_MAX_MS);
    const gen = this.generation;
    logger.warn({ matchID: this.matchID, kind, delayMs }, 'storage unavailable, retry scheduled');
    this.storageRetryPending = true;
    this.timer = this.deps.timers.setTimeout(() => {
      this.timer = null;
      this.storageRetryPending = false;
      void this.enqueue(() => (kind === 'auto' ? this.runAuto(gen) : this.runTimeout(gen)));
    }, delayMs);
  }

  private setStorageHealth(healthy: boolean): void {
    if (this.storageUnhealthy === !healthy) return;
    this.storageUnhealthy = !healthy;
    if (healthy) this.storageBackoffMs = STORAGE_BACKOFF_START_MS;
    logger.warn({ matchID: this.matchID, healthy }, 'storage health changed');
    try {
      this.deps.onStorageHealth?.(healthy);
    } catch (err) {
      logger.error({ matchID: this.matchID, err }, 'onStorageHealth failed');
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.deps.timers.setTimeout(resolve, ms);
    });
  }

  /**
   * 写快照：抛错时按 100 ms、400 ms 快速重试。
   * 之前的尝试抛过错时，后面得到 'conflict' 可能只是「上次其实写成功了、应答丢了」，
   * 此时读一次库里的版本号，等于本步的新版本就当成功。
   */
  private async persistWithRetry(
    next: MatchState<SetupState>,
    expectedStateID: number,
    seats?: readonly RoomSeat[],
  ): Promise<'ok' | 'conflict' | 'error'> {
    let threw = false;
    for (let attempt = 0; attempt <= PERSIST_RETRY_DELAYS_MS.length; attempt++) {
      if (attempt > 0) await this.sleep(PERSIST_RETRY_DELAYS_MS[attempt - 1]!);
      try {
        const result = await this.deps.persist(next, expectedStateID, seats);
        if (result === 'ok') return 'ok';
        if (!threw) return 'conflict';
        const stored = (await this.deps.loadStoredVersion?.()) ?? null;
        if (stored === next.stateID && next.stateID !== expectedStateID) return 'ok';
        if (stored !== null && stored !== expectedStateID) return 'conflict';
        // 库里仍是旧版本（或没读到）：写入没有生效，继续重试
        threw = true;
      } catch (err) {
        threw = true;
        logger.warn({ matchID: this.matchID, attempt: attempt + 1, err }, 'persist attempt failed');
      }
    }
    return 'error';
  }

  /** 记一次自动步失败（被拒或抛异常）；未到上限就重新排程，排程本身出错只记日志 */
  private countAutoFailure(kind: 'auto' | 'timeout', reason: string): void {
    if (this.closed || this.over) return;
    this.autoRejects += 1;
    if (this.autoRejects >= MAX_AUTO_FAILURES) {
      logger.error(
        { matchID: this.matchID, kind, reason },
        'automatic move rejected repeatedly, stop scheduling',
      );
      return;
    }
    logger.warn({ matchID: this.matchID, kind, reason }, 'automatic move rejected');
    try {
      this.schedule();
    } catch (err) {
      logger.error({ matchID: this.matchID, err }, 'schedule failed');
    }
  }

  /** Bot 自动步与 Bot 座位不算「真人的活动」 */
  private reportSeatActivity(seat: string, kind: 'player' | 'timeout'): void {
    try {
      this.deps.onSeatActivity?.(seat, kind);
    } catch (err) {
      logger.error({ matchID: this.matchID, seat, err }, 'onSeatActivity failed');
    }
  }

  /** 执行一步：运行器 → 快照 → 推进状态 → 排程 → 归档回调 */
  private async step(request: MoveRequest, source: StepOutput['source']): Promise<SubmitResult> {
    const before = this.state;
    const outcome = applyMove(this.deps.game, before, request);
    if (!outcome.ok) {
      logger.info(
        {
          matchID: this.matchID,
          seat: request.playerID,
          move: request.move,
          reason: outcome.reason,
        },
        'move rejected',
      );
      return { ok: false, code: outcome.reason };
    }

    // 抽牌选择时间到是正常推进；回合外的应答也不累计挂机。
    const seat = this.seatList.find((s) => s.seat === request.playerID && !s.isBot && !s.departed);
    const activity =
      seat && !(source === 'timeout' && request.move === 'doDraw' && before.G.turnPhase === 'draw')
        ? seatActivityKind(source, seat.seat, before.ctx.currentPlayer)
        : null;
    const turnTimeouts = seat?.turnTimeouts ?? 0;
    const gameOver = outcome.state.ctx.gameover !== undefined;
    const countTimeout = activity === 'timeout' && turnTimeouts < REPUTATION_TIMEOUT_THRESHOLD;
    const seats =
      this.mode === 'matchmaking' && (countTimeout || gameOver)
        ? this.seatList.map((s) => {
            const next = countTimeout && s === seat ? { ...s, turnTimeouts: turnTimeouts + 1 } : s;
            return gameOver && !next.isBot && !next.departed && this.deps.isAbandoned?.(next.seat)
              ? { ...next, departed: true }
              : next;
          })
        : undefined;
    const persisted = await this.persistWithRetry(outcome.state, before.stateID, seats);
    // 等写快照期间房间可能已被关闭（撤销、关停、被新房间替换）：这一步不能再生效，
    // 否则旧房间会推进状态、向连接下发，并触发已不属于它的回调
    if (this.closed) {
      logger.warn(
        { matchID: this.matchID, stateID: before.stateID },
        'room closed while persisting, step discarded',
      );
      return { ok: false, code: 'match_over' };
    }
    if (persisted === 'error') {
      // 存储暂时不可用：这一步不生效，房间保持开着，等存储恢复
      logger.error(
        { matchID: this.matchID, stateID: before.stateID },
        'persist failed after retries, step not applied',
      );
      this.setStorageHealth(false);
      return { ok: false, code: 'internal_error' };
    }
    if (persisted === 'conflict') {
      logger.error(
        { matchID: this.matchID, stateID: before.stateID },
        'persist conflict, closing room',
      );
      this.fatal('persist_conflict');
      return { ok: false, code: 'internal_error' };
    }
    this.setStorageHealth(true);

    this.state = outcome.state;
    if (seats) this.seatList = seats;
    this.autoRejects = 0;
    this.timeoutMisses = 0;
    if (activity !== null) this.reportSeatActivity(request.playerID, activity);
    logger.info(
      {
        matchID: this.matchID,
        seat: request.playerID,
        move: request.move,
        stateID: outcome.state.stateID,
        source,
      },
      'move accepted',
    );

    if (gameOver) {
      this.over = true;
      this.responseWindow = null;
      this.clearTimer();
    } else {
      try {
        this.schedule();
      } catch (err) {
        // 这一步已落盘，排程出错不能挡住归档与下发
        logger.error(
          { matchID: this.matchID, stateID: outcome.state.stateID, err },
          'schedule failed',
        );
      }
    }

    try {
      await this.deps.onStep({
        state: outcome.state,
        events: outcome.events,
        request,
        source,
        deadlineAt: this.deadlineAt(),
      });
    } catch (err) {
      logger.error({ matchID: this.matchID, err }, 'onStep failed');
    }

    if (gameOver) {
      logger.info({ matchID: this.matchID, stateID: outcome.state.stateID }, 'match over');
      try {
        await this.deps.onGameOver(outcome.state);
      } catch (err) {
        logger.error({ matchID: this.matchID, err }, 'onGameOver failed');
      }
    }

    return { ok: true, stateID: outcome.state.stateID };
  }
}
