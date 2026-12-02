// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { readLocalSaveMeta } from '@/lib/localSaveAccess';
import { LocalMatchRuntime } from '@/components/LocalMatchRuntime';
import LocalMatch from './index';

vi.mock('@/lib/localSaveAccess', () => ({ readLocalSaveMeta: vi.fn() }));
vi.mock('@/components/LocalMatchRuntime', () => ({ LocalMatchRuntime: vi.fn(() => null) }));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(LocalMatchRuntime).mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('选择新局规则之前可返回续玩，只有确认十人新局后才启动 Worker', async () => {
  vi.mocked(readLocalSaveMeta).mockResolvedValue({
    format: 1,
    engineSchema: 20,
    turn: 9,
    stateID: 17,
    savedAt: 1234,
    playerCount: 5,
  });
  await act(async () => {
    root.render(
      <MemoryRouter>
        <LocalMatch />
      </MemoryRouter>,
    );
  });
  const click = (text: string) => {
    const button = Array.from(container.querySelectorAll('button')).find(
      (el) => el.textContent === text,
    );
    expect(button, text).toBeDefined();
    act(() => button!.click());
  };

  expect(container.querySelector('a')?.getAttribute('href')).toBe('/');
  click('开新局');
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/');
  expect(Array.from(container.querySelectorAll('fieldset button'), (el) => el.textContent)).toEqual(
    ['4', '5', '6', '7', '8', '9', '10'],
  );
  click('返回续玩');
  expect(container.querySelector('[data-testid="local-resume-summary"]')?.textContent).toContain(
    '9',
  );
  expect(LocalMatchRuntime).not.toHaveBeenCalled();
  click('开新局');
  click('10');
  const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
  expect(Array.from(checkboxes, (el) => el.checked)).toEqual([false, false]);
  act(() => checkboxes[0]!.click());
  act(() => checkboxes[1]!.click());
  click('开始游戏');
  expect(vi.mocked(LocalMatchRuntime).mock.lastCall?.[0]).toMatchObject({
    playerCount: 10,
    resume: false,
    persist: true,
    exCardsEnabled: true,
    expansionEnabled: true,
  });
  expect(container.querySelector('a')).toBeNull();
});
