// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../../../i18n';
import { getAudioManager } from '../../../../lib/audio';
import type { MatchController } from '../../controllerTypes';
import { MatchFx } from '../MatchFx';
import { EMPTY_FX_QUEUE } from '../fxQueue';
import { FxPlaybackContext } from '../useFxPlayer';
import type { FxCue } from '../cues';

let root: Root;
const controller = {
  viewerSeat: 'a',
  nicknameOf: (seat: string) => seat,
  turn: { isMine: false },
} as unknown as MatchController;
const play: FxCue = { kind: 'play', player: 'b', card: 'action_kick' };
const dice: FxCue = {
  kind: 'dice',
  purpose: 'shoot',
  by: 'b',
  target: 'a',
  rolls: [{ player: 'a', dice: [4] }],
};
function render(cue: FxCue, reduced: boolean) {
  const playing = { id: cue.kind === 'play' ? 1 : 2, cue, durationMs: 1200 };
  act(() =>
    root.render(
      <StrictMode>
        <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
          <FxPlaybackContext.Provider value={{ ...EMPTY_FX_QUEUE, playing }}>
            <MatchFx controller={controller} straddle={false} />
          </FxPlaybackContext.Provider>
        </MotionConfig>
      </StrictMode>,
    ),
  );
  expect(document.querySelector('[data-testid="match-fx"]')?.getAttribute('data-cue')).toBe(
    cue.kind,
  );
  expect(document.querySelector('[data-testid="fx-caption"]')?.textContent).toBeTruthy();
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(getAudioManager(), 'play').mockImplementation(() => {});
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('没有 WebGL 时保留原有出牌与掷骰节点', () => {
  render(play, false);
  expect(document.querySelector('[data-testid="fx-played-card"]')).not.toBeNull();
  render(dice, false);
  expect(document.querySelector('[data-testid="fx-dice"]')).not.toBeNull();
  expect(document.querySelector('canvas')).toBeNull();
});
it('减少动效只显示静态说明，不探测画布上下文', () => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
  for (const cue of [play, dice]) {
    render(cue, true);
    expect(document.querySelector('[data-testid="match-fx"]')?.childElementCount).toBe(1);
  }
  expect(context).not.toHaveBeenCalled();
});
