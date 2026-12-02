// 解封响应窗口的倒计时：每次开窗由对应的弹窗实例启动。
// 本地来源到点自动放弃（startAutoPass），
// 联机时由服务端代发，这里只按服务端给出的截止时间显示剩余秒数。

import { useEffect, useState } from 'react';
import { remainingSeconds, useSecondClock } from '../MatchRuntime/deadline';
import { startAutoPass } from './autoPass';

export interface UseUnlockResponseOptions {
  timeoutMs: number;
  makeMove: (move: string, args: unknown[], opts?: { silent?: boolean }) => Promise<unknown> | void;
  /** 到点自动放弃；联机时由服务端代发，传 false。缺省 true */
  autoPass?: boolean;
  /** 服务端给出的截止时间（毫秒时间戳）；autoPass 为 false 时用它显示倒计时 */
  deadlineAt?: number | null;
}

export interface UnlockResponseModel {
  /** 剩余秒数；没有截止信息为 null */
  readonly remainingSec: number | null;
  /** 剩余比例 0..1（进度条用）；没有截止信息或总时长未知为 null */
  readonly fraction: number | null;
}

/** 剩余比例：剩余秒数相对窗口总时长，夹在 0..1；总时长或剩余未知返回 null */
export function countdownFraction(remainingSec: number | null, timeoutMs: number): number | null {
  if (remainingSec === null || timeoutMs <= 0) return null;
  return Math.min(1, Math.max(0, (remainingSec * 1000) / timeoutMs));
}

export function useUnlockResponse({
  timeoutMs,
  makeMove,
  autoPass = true,
  deadlineAt = null,
}: UseUnlockResponseOptions): UnlockResponseModel {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!autoPass) return;
    const startAt = Date.now();
    const id = setInterval(() => setElapsed(Date.now() - startAt), 500);
    return () => clearInterval(id);
  }, [autoPass]);

  useEffect(() => {
    const stop = startAutoPass({
      active: true,
      autoPass,
      timeoutMs,
      makeMove,
    });
    return stop ?? undefined;
  }, [autoPass, timeoutMs, makeMove]);

  const serverClock = useSecondClock(!autoPass);

  const remainingMs = Math.max(0, timeoutMs - elapsed);
  const remainingSec = autoPass
    ? Math.ceil(remainingMs / 1000)
    : remainingSeconds(deadlineAt, serverClock);

  return { remainingSec, fraction: countdownFraction(remainingSec, timeoutMs) };
}
