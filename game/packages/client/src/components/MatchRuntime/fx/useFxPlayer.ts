// 订阅来源的事件，把动作排进队列逐个播放
// 返回当前正在播的动作（没有为 null），由动画层按它渲染。

import { createContext, useEffect, useState } from 'react';
import type { EventFeed } from '../../../match/eventFeed';
import { deriveCueTarget } from './pixi/pixiFxMath';
import { cuesFromEvents } from './cues';
import { EMPTY_FX_QUEUE, enqueueCues, finishCue, startNext, type FxQueueState } from './fxQueue';

export const FxPlaybackContext = createContext(EMPTY_FX_QUEUE);

export function useFxPlayer(feed: EventFeed, showDiceDemo: boolean): FxQueueState {
  const [state, setState] = useState(EMPTY_FX_QUEUE);

  useEffect(
    () =>
      feed.subscribe((batch) => {
        // 正式牌桌在掷骰弹层揭点。只有独立的演示事件需要动画层播放骰子。
        const actions = cuesFromEvents(batch.events);
        const cues = actions
          .filter((cue) => cue.kind !== 'dice' || showDiceDemo)
          .map((cue) => {
            const target = deriveCueTarget(cue, actions);
            return target ? { ...cue, target } : cue;
          });
        if (cues.length > 0) setState((s) => startNext(enqueueCues(s, cues)));
      }),
    [feed, showDiceDemo],
  );

  const { playing } = state;
  useEffect(() => {
    if (playing === null) return;
    const timer = setTimeout(
      () => setState((s) => startNext(finishCue(s, playing.id))),
      playing.durationMs,
    );
    return () => clearTimeout(timer);
  }, [playing]);

  return state;
}
