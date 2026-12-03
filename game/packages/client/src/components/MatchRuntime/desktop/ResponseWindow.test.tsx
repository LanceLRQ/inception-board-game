// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import '../../../i18n';
import { getAudioManager } from '../../../lib/audio';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import type { MatchController, MatchMakeMove } from '../controllerTypes';
import { ResponseWindow } from './ResponseWindow';

const scenario = buildFixtureScenario('thief-pending');
const view = scenario.view.G as MatchView;
const makeMove = vi.fn<MatchMakeMove>();
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  makeMove.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(currentView = view) {
  const controller = {
    kind: 'remote',
    viewerSeat: scenario.seat,
    nicknameOf: (seat: string) => seat,
    view: currentView,
    turn: { deadlineAt: null },
    makeMove,
  } as unknown as MatchController;
  await act(async () =>
    root.render(
      <StrictMode>
        <ResponseWindow controller={controller} />
      </StrictMode>,
    ),
  );
}

const pass = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="unlock-response-pass"]')!;
const cancel = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="unlock-response-cancel"]')!;

it('连点只提交一次，成功回包后仍锁定，直到同回合的下一次解封', async () => {
  await render();
  expect(cancel().disabled).toBe(false);
  act(() => {
    pass().click();
    pass().click();
    cancel().click();
  });
  expect(makeMove).toHaveBeenCalledTimes(1);
  expect(makeMove.mock.calls[0]?.[0]).toBe('passResponse');
  expect(pass().disabled).toBe(true);
  expect(cancel().disabled).toBe(true);

  await render({ ...view });
  expect(pass().disabled).toBe(true);
  await render({ ...view, playedCardsThisTurn: [...view.playedCardsThisTurn, 'action_unlock'] });
  expect(pass().disabled).toBe(false);
  await act(async () => pass().click());
  expect(makeMove).toHaveBeenCalledTimes(2);
});

it('拒单后可以在同一窗口改用另一种响应', async () => {
  makeMove.mockResolvedValueOnce({ ok: false, code: 'invalid_move' });
  await render();
  await act(async () => pass().click());
  expect(pass().disabled).toBe(false);
  expect(cancel().disabled).toBe(false);
  await act(async () => cancel().click());
  expect(makeMove.mock.calls.map(([move]) => move)).toEqual([
    'passResponse',
    'respondCancelUnlock',
  ]);
  expect(pass().disabled).toBe(true);
});

it.each([1, 3])('放过前提示心锁 %s 的变化，无解封牌时把放过作为主操作', async (from) => {
  const layer = view.pendingUnlock!.layer;
  await render({
    ...view,
    layers: { ...view.layers, [layer]: { ...view.layers[layer]!, heartLockValue: from } },
    players: { ...view.players, [scenario.seat]: { ...view.players[scenario.seat]!, hand: [] } },
  });
  const text = pass().closest('[role="dialog"]')?.textContent;
  expect(text).toContain(`心锁 ${from} → ${from - 1}`);
  expect(text?.includes('金库将开启')).toBe(from === 1);
  expect(text).toContain('无解封牌，可直接放过');
  expect(pass().classList.contains('tabletop-primary')).toBe(true);
  expect(cancel().disabled).toBe(true);
});

it('只在本人看到新的解封响应时提示一次', async () => {
  const sound = vi.spyOn(getAudioManager(), 'play').mockImplementation(() => {});
  await render({ ...view, pendingUnlock: null, pendingResponseWindow: null });
  expect(sound).not.toHaveBeenCalled();
  await render();
  await render({ ...view });
  expect(sound.mock.calls.map(([key]) => key)).toEqual(['response-alert']);
  await render({ ...view, playedCardsThisTurn: [...view.playedCardsThisTurn, 'action_unlock'] });
  expect(sound).toHaveBeenCalledTimes(2);
});
