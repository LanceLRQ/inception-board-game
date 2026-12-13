// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LONG_PRESS_MS } from '../../../lib/interactionConfig';
import type { HandCardItem, MatchController } from '../controllerTypes';
import { HandSelectionProvider } from '../shared/HandSelection';
import { MobileDock } from '../mobile/MobileDock';
import { DesktopDock } from './DesktopDock';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

describe('空手牌操作区', () => {
  it.each([
    ['draw', 'action-draw'],
    ['action', 'action-end'],
    ['discard', 'action-skip-discard'],
  ])('%s 阶段操作位于空手牌中央，技能在主操作之前', (phase, actionId) => {
    const controller = {
      hand: { available: true, items: [], overflow: 0, mustDiscard: false },
      turn: { isMine: true, phase },
      winner: null,
      skillPanel: null,
      entries: [],
      actions: { canConfirmDiscard: false, discardSelected: 0, discardRequired: 0 },
      preview: {},
      play: {},
    } as unknown as MatchController;
    const html = renderToStaticMarkup(
      <HandSelectionProvider controller={controller}>
        <DesktopDock controller={controller} />
      </HandSelectionProvider>,
    );
    const emptyStart = html.indexOf('class="tabletop-hand-empty"');
    const skillStart = html.indexOf('data-testid="dock-skill"');
    const actionStart = html.indexOf(`data-testid="${actionId}"`);
    expect(emptyStart).toBeGreaterThan(0);
    expect(skillStart).toBeGreaterThan(emptyStart);
    expect(actionStart).toBeGreaterThan(skillStart);
    expect(html.slice(actionStart)).toContain('class="tabletop-primary');
    expect(html.match(/data-testid="dock-ops"/g)).toHaveLength(1);
    expect(html).not.toContain('点选手牌');
  });

  it('其他玩家的回合不显示结束行动或跳过弃牌', () => {
    const controller = {
      hand: { available: true, items: [], overflow: 0, mustDiscard: false },
      turn: { isMine: false, phase: 'action' },
      winner: null,
      skillPanel: null,
      entries: [],
      actions: {},
      preview: {},
      play: {},
    } as unknown as MatchController;
    const html = renderToStaticMarkup(
      <HandSelectionProvider controller={controller}>
        <DesktopDock controller={controller} />
      </HandSelectionProvider>,
    );
    expect(html).not.toContain('data-testid="action-end"');
    expect(html).not.toContain('data-testid="action-skip-discard"');
  });
});

describe('桌面手牌快捷操作', () => {
  let root: ReturnType<typeof createRoot>;
  const commit = vi.fn();
  const open = vi.fn();
  const items: HandCardItem[] = ['action_shoot', 'action_kick', 'action_unlock'].map(
    (card, index) => ({
      card,
      index,
      name: card,
      imageUrl: undefined,
      mode: index === 2 ? 'idle' : 'play',
      blockReason: index === 2 ? 'noHeartLock' : null,
      selected: false,
      pending: false,
    }),
  );
  const controller = {
    hand: { available: true, items, overflow: 0, mustDiscard: false },
    turn: { isMine: true, number: 1, phase: 'action', actionsBlocked: false },
    winner: null,
    skillPanel: null,
    entries: [],
    actions: { canConfirmDiscard: false, discardSelected: 0, discardRequired: 0 },
    preview: { open },
    play: { commit, pending: null },
    chat: { available: false },
  } as unknown as MatchController;

  function render(current = controller, mobile = false) {
    act(() =>
      root.render(
        <HandSelectionProvider controller={current}>
          {mobile ? <MobileDock controller={current} /> : <DesktopDock controller={current} />}
        </HandSelectionProvider>,
      ),
    );
  }

  const card = (index: number) =>
    document.querySelector<HTMLButtonElement>(`[data-testid="card-${index}"]`)!;
  const selected = () => document.querySelector('[data-reading]')?.getAttribute('data-testid');
  function press(key: string, target: EventTarget = document.activeElement ?? window) {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    act(() => target.dispatchEvent(e));
    return e.defaultPrevented;
  }
  function pointer(type: string, clientY: number, index = 0) {
    const event = new PointerEvent(type, { bubbles: true, pointerType: 'mouse', clientY });
    act(() => card(index).dispatchEvent(event));
  }

  function doubleClick(index: number) {
    act(() => card(index).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    root = createRoot(document.body.appendChild(document.createElement('div')));
    commit.mockClear();
    open.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('数字键切换手牌，Enter 打出已选可打手牌，Escape 清除选择', () => {
    render();
    document.querySelector<HTMLButtonElement>('[data-testid="action-end"]')!.focus();
    expect(press('1')).toBe(true);
    expect(selected()).toBe('card-0');
    press('2');
    expect(selected()).toBe('card-1');
    expect(document.activeElement).toBe(card(1));
    expect(press('Enter')).toBe(true);
    expect(commit.mock.calls).toEqual([['action_kick']]);
    expect(press('Escape')).toBe(true);
    expect(selected()).toBeUndefined();
    press('2');
    press('2');
    expect(selected()).toBeUndefined();
    expect(press('9')).toBe(false);
  });

  it.each(['input', 'textarea', 'select', 'contenteditable', 'role', 'aria-modal'])(
    '焦点或弹窗为 %s 时，三个快捷键都让出',
    (kind) => {
      render();
      press('1');
      const element = document.body.appendChild(
        document.createElement(['input', 'textarea', 'select'].includes(kind) ? kind : 'div'),
      );
      if (kind === 'role' || kind === 'aria-modal') {
        element.setAttribute(kind, kind === 'role' ? 'dialog' : 'true');
      } else if (kind === 'contenteditable') {
        element.setAttribute('contenteditable', 'true');
        const child = element.appendChild(document.createElement('span'));
        child.tabIndex = 0;
        child.focus();
      } else element.focus();
      for (const key of ['2', 'Enter', 'Escape']) expect(press(key)).toBe(false);
      expect(selected()).toBe('card-0');
      expect(commit).not.toHaveBeenCalled();
    },
  );

  it('隐藏的弹窗不占用快捷键，其他按钮保留 Enter 的原生操作', () => {
    render();
    const hidden = document.body.appendChild(document.createElement('div'));
    hidden.hidden = true;
    hidden.appendChild(document.createElement('div')).setAttribute('role', 'dialog');
    expect(press('1')).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-testid="action-end"]')!.focus();
    expect(press('Enter')).toBe(false);
    expect(commit).not.toHaveBeenCalled();
  });

  it('拖过阈值后松手只出一次，移动取消长按', () => {
    vi.useFakeTimers();
    render();
    pointer('pointerdown', 300);
    pointer('pointermove', 210);
    expect(card(0).dataset.dragging).toBe('ready');
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    pointer('pointerup', 210);
    pointer('lostpointercapture', 210);
    expect(open).not.toHaveBeenCalled();
    expect(commit.mock.calls).toEqual([['action_shoot']]);
    expect(selected()).toBeUndefined();
    expect(card(0).dataset.dragging).toBeUndefined();
  });

  it('越线又收回或系统取消时不出牌、不误选', () => {
    render();
    pointer('pointerdown', 200);
    pointer('pointermove', 100);
    pointer('pointermove', 175);
    expect(card(0).dataset.dragging).toBe('moving');
    pointer('pointerup', 175);
    pointer('pointerdown', 200);
    pointer('pointermove', 100);
    pointer('pointercancel', 100);
    expect(card(0).dataset.dragging).toBeUndefined();
    expect(commit).not.toHaveBeenCalled();
    expect(selected()).toBeUndefined();
  });

  it('长按打开详情后再拖动不会出牌，下一次单击仍可选牌', () => {
    vi.useFakeTimers();
    render();
    pointer('pointerdown', 200);
    act(() => vi.advanceTimersByTime(2000));
    pointer('pointermove', 60);
    pointer('pointerup', 60);
    expect(open.mock.calls).toEqual([['action_shoot']]);
    expect(commit).not.toHaveBeenCalled();
    pointer('pointerdown', 200);
    pointer('pointerup', 200);
    expect(card(0).getAttribute('aria-pressed')).toBe('true');
  });

  it('不可打的牌与移动端手牌不响应拖拽', () => {
    for (const mobile of [false, true]) {
      render(controller, mobile);
      const index = mobile ? 0 : 2;
      pointer('pointerdown', 200, index);
      pointer('pointermove', 60, index);
      expect(card(index).dataset.dragging).toBeUndefined();
      pointer('pointerup', 60, index);
    }
    expect(commit).not.toHaveBeenCalled();
    expect(selected()).toBeUndefined();
  });

  it('双击直接打出可打牌，无法打出的牌仍能查看解析', () => {
    render();
    doubleClick(1);
    doubleClick(2);
    expect(commit.mock.calls).toEqual([['action_kick']]);
    expect(open.mock.calls).toEqual([['action_unlock']]);
  });

  it('正在出牌或不在本人行动阶段时，双击和 Enter 都不出牌', () => {
    render({
      ...controller,
      play: {
        ...controller.play,
        pending: { card: 'action_shoot', needsTarget: 'player', move: 'playShoot' },
      },
    });
    press('1');
    press('Enter');
    doubleClick(0);
    render({ ...controller, turn: { ...controller.turn, isMine: false } });
    press('2');
    press('Enter');
    doubleClick(1);
    expect(commit).not.toHaveBeenCalled();
  });

  it('移动端继续用点按选牌、长按看详情，并让出桌面快捷键', () => {
    vi.useFakeTimers();
    render(controller, true);
    expect(press('1')).toBe(false);
    act(() => card(1).click());
    expect(selected()).toBe('card-1');
    expect(press('Enter')).toBe(false);
    act(() =>
      card(1).dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }),
      ),
    );
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(open.mock.calls).toEqual([['action_kick']]);
    doubleClick(1);
    expect(commit).not.toHaveBeenCalled();
  });

  it('有可用抽牌技能时，给技能按钮高亮并保留抽牌主按钮', () => {
    render({
      ...controller,
      turn: { ...controller.turn, phase: 'draw' },
      skillPanel: {
        context: {
          characterId: 'thief_aries',
          turnPhase: 'draw',
          isHumanTurn: true,
          isAlive: true,
          humanLayer: 1,
          masterLayer: 1,
          hasPending: false,
          skillUsedThisTurn: {},
          hand: [],
          faction: 'thief',
          usedNightmareCount: 1,
        },
        targetIds: [],
        lostTargetIds: [],
        nicknames: {},
        invoke: vi.fn(),
      },
    });
    expect(document.querySelector('[data-testid="dock-skill"]')?.getAttribute('data-ready')).toBe(
      'true',
    );
    expect(document.querySelector('[data-testid="action-draw"]')).not.toBeNull();
  });
});
