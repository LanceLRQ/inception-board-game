// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../i18n';
import { getCardImageUrl } from '../../lib/cardImages';
import { CardMiniStrip, CardPickerGrid, CardPickerTile } from './index';

let container: HTMLDivElement;
let root: Root;
const render = (node: ReactNode) => act(() => root.render(node));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('用原版卡图和可读卡名呈现原生选牌按钮', () => {
  const onClick = vi.fn();
  render(
    <CardPickerGrid testId="picker">
      <CardPickerTile cardId="action_shoot" selected={false} onClick={onClick} testId="shoot" />
    </CardPickerGrid>,
  );
  const button = container.querySelector<HTMLButtonElement>('[data-testid="picker"] button')!;
  expect(button.type).toBe('button');
  expect(button.dataset.testid).toBe('shoot');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  expect(button.textContent).toBe('SHOOT');
  expect(button.querySelector('img')?.getAttribute('src')).toBe(getCardImageUrl('action_shoot'));
  expect(button.querySelector('img')?.alt).toBe('');
  expect(button.querySelector('svg, button')).toBeNull();
  act(() => button.click());
  expect(onClick).toHaveBeenCalledOnce();
});

it('选中时保留顺序和数量，未提供顺序时显示勾选', () => {
  const onClick = vi.fn();
  render(
    <CardPickerTile
      cardId="action_shoot"
      selected
      orderBadge={2}
      orderBadgeTestId="order"
      count={3}
      tone="ok"
      onClick={onClick}
    />,
  );
  const button = container.querySelector('button')!;
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(button.dataset.tone).toBe('ok');
  expect(button.querySelector('[data-testid="order"]')?.textContent).toBe('2');
  expect(button.textContent).toContain('×3');
  expect(button.querySelector('svg')).toBeNull();

  render(<CardPickerTile cardId="action_shoot" selected count={1} onClick={onClick} />);
  expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  expect(button.querySelector('[data-testid="order"]')).toBeNull();
  expect(button.textContent).toBe('SHOOT');
});

it('转发分配状态和禁用提示，卡图加载失败时仍保留一份卡名', () => {
  const onClick = vi.fn();
  render(
    <CardPickerTile
      cardId="action_shoot"
      label="自定义卡名"
      sublabel="→ 玩家甲"
      ariaLabel="自定义卡名，分给玩家甲"
      title="不可选"
      dataAssigned="p1"
      compact
      disabled
      onClick={onClick}
    />,
  );
  const button = container.querySelector('button')!;
  expect(button.disabled).toBe(true);
  expect(button.title).toBe('不可选');
  expect(button.dataset.assigned).toBe('p1');
  expect(button.getAttribute('aria-label')).toBe('自定义卡名，分给玩家甲');
  expect(button.hasAttribute('aria-pressed')).toBe(false);
  act(() => button.querySelector('img')!.dispatchEvent(new Event('error')));
  expect(button.querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
  expect(button.textContent).toBe('自定义卡名→ 玩家甲');
  act(() => button.click());
  expect(onClick).not.toHaveBeenCalled();
});

it('缩略条依次显示卡图和卡名，空堆显示空态文案', () => {
  render(<CardMiniStrip cards={['action_shoot', 'action_dream_transit']} emptyText="空堆" />);
  expect([...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
    getCardImageUrl('action_shoot'),
    getCardImageUrl('action_dream_transit'),
  ]);
  expect(container.textContent).toBe('SHOOT梦境穿梭剂');
  expect(container.querySelector('button')).toBeNull();

  render(<CardMiniStrip cards={[]} emptyText="空堆" />);
  expect(container.textContent).toBe('空堆');
  expect(container.querySelector('img')).toBeNull();
});
