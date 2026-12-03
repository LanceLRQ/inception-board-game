// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import '../../../i18n';
import { getCardImageUrl } from '../../../lib/cardImages';
import { getCardName } from '../../../lib/cards';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import type { FixtureScenarioId } from '../../../match/fixtures/scenarios';
import type { MatchController } from '../controllerTypes';
import { useAwaitedResponse } from '../response/useAwaitedResponse';
import { AwaitedResponseSheet } from './AwaitedResponseSheet';

const makeMove = vi.fn(async () => ({ ok: true as const }));

function SheetHarness({ view, seat }: { view: MatchView; seat: string }) {
  const response = useAwaitedResponse({ view, seat, makeMove, deadlineSeconds: null });
  const action = response.actions.find(({ effect }) => effect.type === 'sheet')!;
  const controller = { response, nicknameOf: (id: string) => id } as MatchController;
  return (
    <>
      <button type="button" data-testid="open-sheet" onClick={() => response.perform(action)}>
        打开应答
      </button>
      <AwaitedResponseSheet controller={controller} />
    </>
  );
}

let root: Root;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const art = (node: HTMLElement) => node.querySelector('img')?.getAttribute('src');

function open(scenarioId: FixtureScenarioId) {
  const scenario = buildFixtureScenario(scenarioId);
  act(() => root.render(<SheetHarness view={scenario.view.G as MatchView} seat={scenario.seat} />));
  act(() => byId('open-sheet').click());
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  makeMove.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it.each([
  'thief-pending-terrorist',
  'thief-pending-levy',
  'thief-pending-kill-handover',
  'master-pending-saturn',
] as const)('%s 用卡面选中对应手牌位置', (scenario) => {
  open(scenario);
  const option = byId('awaited-sheet-hand').querySelector('button')!;
  expect(option.dataset.testid).toMatch(/^awaited-card-\d+$/);
  expect(art(option)).toMatch(/^\/cards\/action\//);
  expect(option.getAttribute('aria-pressed')).toBe('false');
  act(() => option.click());
  expect(option.getAttribute('aria-pressed')).toBe('true');
  expect(option.querySelector('[data-testid^="awaited-order-"]')).toBeNull();
});

it('天秤分牌后实时把预览卡图和文字移到第二堆', () => {
  open('thief-pending-libra-split');
  const option = byId('awaited-card-0');
  const first = byId('awaited-pile-1');
  const second = byId('awaited-pile-2');
  expect(art(option)).toMatch(/^\/cards\/action\//);
  expect(art(first)).toBe(art(option));
  expect(art(second)).toBeUndefined();
  act(() => option.click());
  expect(option.getAttribute('aria-pressed')).toBe('true');
  expect(art(second)).toBe(art(option));
  expect(second.textContent).toContain(option.textContent);
  expect(second.querySelector('button')).toBeNull();
});

it('天秤挑堆时显示两堆缩略图，并保留原选取动作', async () => {
  open('thief-pending-libra-pick');
  expect(art(byId('awaited-pile-1'))).toMatch(/^\/cards\/action\//);
  expect(art(byId('awaited-pile-2'))).toMatch(/^\/cards\/action\//);
  await act(async () => byId('awaited-take-2').click());
  expect(makeMove).toHaveBeenCalledWith('resolveLibraPick', ['pile2']);
});

it('达尔文按选牌顺序显示角标，取消后更新剩余牌的顺序', () => {
  open('thief-pending-darwin');
  expect(art(byId('awaited-card-1'))).toMatch(/^\/cards\/action\//);
  act(() => byId('awaited-card-1').click());
  act(() => byId('awaited-card-0').click());
  expect(byId('awaited-order-1').textContent).toBe('1');
  expect(byId('awaited-order-0').textContent).toBe('2');
  act(() => byId('awaited-card-1').click());
  expect(byId('awaited-order-1')).toBeNull();
  expect(byId('awaited-order-0').textContent).toBe('1');
});

it('雅典娜将同名弃牌合并到一张带数量角标的可选卡面', () => {
  open('thief-pending-athena');
  const discard = byId('awaited-sheet-discard');
  const kick = byId('awaited-discard-action_kick');
  expect(discard.contains(kick)).toBe(true);
  expect(art(kick)).toBe(getCardImageUrl('action_kick'));
  expect(kick.textContent).toBe(`${getCardName('action_kick')}×2`);
  act(() => kick.click());
  expect(kick.getAttribute('aria-pressed')).toBe('true');
});
