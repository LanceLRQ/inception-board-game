// @vitest-environment jsdom
import type { MatchView } from '@icgame/game-engine';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { getCardImageUrl } from '../../lib/cardImages';
import { createEventEmitter, type EventEmitter } from '../../match/eventFeed';
import { buildFixtureScenario } from '../../match/fixtures/buildScenario';
import type { MatchSource } from '../../match/matchSource';
import { createFixtureSource } from '../../match/useFixtureMatchSource';
import { CardDetailModal } from '../CardDetailModal';
import { DesktopLayout } from './desktop/DesktopLayout';
import { MobileLayout } from './mobile/MobileLayout';
import { useBoardModel } from './model/useBoardModel';
import { HandSelectionProvider } from './shared/HandSelection';
import { MatchHistoryProvider } from './shared/MatchHistoryPanel';
import { useMatchController } from './useMatchController';

vi.mock('./useMatchAssets', () => ({
  useMatchAssets: () => ({ entry: null, background: null, entryDone: true }),
}));

function Tabletop({ source, mobile = false }: { source: MatchSource; mobile?: boolean }) {
  const controller = useMatchController(source);
  const boardHandle = useBoardModel(controller);
  const Layout = mobile ? MobileLayout : DesktopLayout;
  return (
    <MatchHistoryProvider source={source} nicknameOf={controller.nicknameOf}>
      <HandSelectionProvider controller={controller}>
        <Layout controller={controller} boardHandle={boardHandle} />
        <CardDetailModal cardId={controller.preview.cardId} onClose={controller.preview.close} />
      </HandSelectionProvider>
    </MatchHistoryProvider>
  );
}

let root: Root;
let source: MatchSource;
let events: EventEmitter;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const reference = () => document.querySelector('.tabletop-reference')!;
const buttonIn = (element: ParentNode, label: string) =>
  [...element.querySelectorAll('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === label,
  );
const render = (next = source, mobile = false) =>
  act(() => root.render(<Tabletop source={next} mobile={mobile} />));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  events = createEventEmitter();
  source = createFixtureSource(buildFixtureScenario('tabletop-normal', 6), {}, undefined, events);
});

afterEach(async () => {
  await act(() => root.unmount());
  document.body.replaceChildren();
  await i18n.changeLanguage('zh-CN');
  vi.unstubAllGlobals();
});

describe('对局上下文', () => {
  it('显示本人当前阵营、角色和技能，可打开完整角色卡', async () => {
    const view = source.view!;
    const match = view.G as MatchView;
    const self = source.seat!;
    const bribed = {
      ...match,
      players: { ...match.players, [self]: { ...match.players[self]!, faction: 'master' } },
    } satisfies MatchView;
    render({ ...source, view: { ...view, G: bribed } });

    expect(reference().textContent).toContain('我的身份');
    expect(reference().textContent).toContain('梦主');
    expect(reference().textContent).toContain('空间女王');
    expect(reference().textContent).toContain('当另一位玩家成功解锁时');
    expect(reference().querySelector('img')?.getAttribute('src')).toBe(
      getCardImageUrl('thief_space_queen'),
    );
    await act(() => buttonIn(reference(), '查看完整角色卡')!.click());
    expect(byId('card-detail-modal')?.querySelector('h2')?.textContent).toBe('空间女王');
  });

  it('悬停仅切换右栏预览，选牌后可在右栏打开完整解析', async () => {
    render();
    const first = byId('card-0')!;
    const pointer = (type: string) =>
      new PointerEvent(type, { bubbles: true, pointerType: 'mouse' });

    act(() => first.dispatchEvent(pointer('pointerover')));
    expect(reference().textContent).toContain('SHOOT');
    expect(byId('hand-commit-play')).toBeNull();
    act(() => first.dispatchEvent(pointer('pointerout')));
    expect(reference().textContent).toContain('我的身份');

    act(() => first.click());
    expect(reference().textContent).toContain('选目标玩家');
    expect(reference().textContent).toContain('令同层的另一位玩家掷1颗骰子');
    await act(() => buttonIn(reference(), '阅读完整卡牌解析')!.click());
    expect(byId('card-detail-modal')?.querySelector('h2')?.textContent).toBe('SHOOT');
  });

  it('实时战报与完整历史共享事件订阅，战报只展示最近的关键动态', async () => {
    const subscribe = vi.spyOn(events, 'subscribe');
    render();
    expect(reference().textContent).toContain('暂无关键动态');

    const specs = [
      ['card_played', { player: 'first', card: 'action_creation' }],
      ['card_played', { player: '1', card: 'action_shoot' }],
      ['player_moved', { player: '1', from: 1, to: 2 }],
      ['player_died', { player: '2', layer: 1, cause: '1' }],
      ['player_revived', { player: '2', layer: 1 }],
      ['heart_lock_changed', { layer: 1, from: 1, to: 0 }],
      ['vault_opened', { layer: 1, openedBy: '1', content: 'coin' }],
      [
        'dice_rolled',
        { purpose: 'shoot', by: '1', target: '2', rolls: [{ player: '2', dice: [4] }] },
      ],
      ['bribe_dealt', { to: '2' }],
      ['phase_changed', { phase: 'discard' }],
    ] as const;
    act(() => {
      specs.forEach(([kind, data], i) => {
        const stateID = i + 1;
        events.emit({
          stateID,
          events: [
            {
              stateID,
              index: 0,
              kind,
              data,
              actor: null,
              secret: { to: [], data: { result: '背叛成功' } },
            },
          ],
        });
      });
    });

    const rows = [...reference().querySelectorAll('ol li')].map((li) => li.textContent ?? '');
    expect(rows).toHaveLength(8);
    expect(rows[0]).toContain('贿赂牌');
    expect(rows[1]).toMatch(/SHOOT 掷骰.* → .*4/);
    expect(rows.at(-1)).toContain('打出【SHOOT】');
    expect(reference().textContent).not.toMatch(/first|进入弃牌阶段|背叛成功/);
    expect(document.querySelectorAll('[data-testid="match-history-open"]')).toHaveLength(1);
    await act(() => buttonIn(reference(), '全部历史')!.click());
    expect(byId('match-history')?.textContent).toContain('进入弃牌阶段');
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('轮换行动者时保留原座次，并只在本人的座位显示我', () => {
    const view = source.view!;
    const order = (view.G as MatchView).playerOrder;
    const first = order[0]!;
    const last = order.at(-1)!;
    const ids = () =>
      [...document.querySelectorAll('[data-testid^="player-seat-"]')].map((seat) =>
        seat.getAttribute('data-testid'),
      );
    const updateTurn = (currentPlayer: string) =>
      render({ ...source, view: { ...view, ctx: { ...view.ctx, currentPlayer } } });

    updateTurn(last);
    expect(ids()).toEqual(order.map((id) => `player-seat-${id}`));
    expect(byId(`player-seat-${last}`)?.textContent).toContain('行动中');
    const list = document.querySelector('.tabletop-player-list')!;
    list.scrollTop = 84;
    updateTurn(first);
    expect(ids()).toEqual(order.map((id) => `player-seat-${id}`));
    expect(list.scrollTop).toBe(84);
    expect(byId(`player-seat-${last}`)?.textContent).not.toContain('行动中');
    expect(byId(`player-seat-${first}`)?.textContent).toContain('行动中');
    const badges = document.querySelectorAll('.tabletop-self-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.textContent).toBe('我');
    expect(badges[0]?.closest('[data-self="true"]')).toBe(byId(`player-seat-${source.seat}`));
  });

  it.each([
    ['zh-CN', '梦主', '梦主：'],
    ['en', 'Master', 'Master: '],
  ])('桌面玩家列表和世界观标明梦主（%s）', async (language, label, prefix) => {
    await i18n.changeLanguage(language);
    const { dreamMasterID, players } = source.view!.G as MatchView;
    render();

    const badge = byId(`player-master-badge-${dreamMasterID}`);
    expect(badge?.textContent).toBe(label);
    expect(badge?.closest('.tabletop-player')).toBe(byId(`player-seat-${dreamMasterID}`));
    expect(document.querySelectorAll('.tabletop-master-badge')).toHaveLength(1);
    expect(byId(`player-avatar-${dreamMasterID}`)?.dataset.master).toBe('true');
    expect(document.querySelector('.tabletop-world')?.textContent).toContain(
      `${prefix}${players[dreamMasterID]!.nickname}`,
    );
  });

  it('完整历史按回合倒序展示，每回合把阶段变化合在一行', async () => {
    render();
    const specs = [
      ['cards_drawn', { player: 'Player 1', count: 1 }],
      ['turn_started', { turn: 4, owner: 'Player 1' }],
      ['phase_changed', { phase: 'draw' }],
      ['cards_drawn', { player: 'Player 1', count: 2 }],
      ['phase_changed', { phase: 'action' }],
      ['phase_changed', { phase: 'discard' }],
      ['turn_started', { turn: 5, owner: 'Player 2' }],
      ['cards_drawn', { player: 'Player 2', count: 3 }],
    ] as const;
    act(() =>
      specs.forEach(([kind, data], i) => {
        const stateID = i + 1;
        events.emit({ stateID, events: [{ stateID, index: 0, kind, data, actor: null }] });
      }),
    );
    await act(() => byId('match-history-open')!.click());
    const dialog = byId('match-history')!;
    expect([...dialog.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual([
      '回合 5 · Player 2 开始行动',
      '回合 4 · Player 1 开始行动',
      '回合未记录',
    ]);
    expect(dialog.textContent).toContain('Player 1 抽取 2 张牌');
    expect(dialog.textContent).toContain('进入抽牌阶段 · 进入出牌阶段 · 进入弃牌阶段');
    expect(dialog.querySelectorAll('li')).toHaveLength(3);
    expect(dialog.textContent).not.toMatch(/第 \d+ 步/);
  });

  it('桌面弃牌堆展示最新弃牌的名称和卡图，仍可打开整堆', async () => {
    const view = source.view!;
    const match = view.G as MatchView;
    const deck = {
      ...match.deck,
      discardPile: ['action_unlock', 'action_shoot'],
    } as MatchView['deck'];
    render({ ...source, view: { ...view, G: { ...match, deck } } });
    const discard = byId('pile-discard')!;
    expect(discard.textContent).toContain('SHOOT');
    expect(discard.title).toBe('SHOOT');
    expect(discard.querySelector('img')?.getAttribute('src')).toBe(getCardImageUrl('action_shoot'));
    await act(() => discard.click());
    expect(
      byId('discard-pile-dialog')?.querySelector('li button')?.getAttribute('aria-label'),
    ).toBe('SHOOT');
  });

  it('手机顶栏提供带无障碍名称的教程按钮，手牌区保留给操作', async () => {
    render(source, true);
    const topbar = document.querySelector('.tabletop-phone-topbar')!;
    const guide = buttonIn(topbar, '游戏教程说明书');
    expect(guide?.getAttribute('aria-label')).toBe('游戏教程说明书');
    expect(guide?.textContent).toBe('');
    expect(buttonIn(byId('hand-dock')!, '游戏教程说明书')).toBeUndefined();
    await act(() => guide!.click());
    expect(byId('game-guide')?.querySelector('h2')?.textContent).toBe('游戏教程说明书');
  });

  it('手机同桌弹窗按语言标明梦主、本人和行动者', async () => {
    await i18n.changeLanguage('en');
    const view = source.view!;
    const { dreamMasterID, players } = view.G as MatchView;
    render(
      { ...source, view: { ...view, ctx: { ...view.ctx, currentPlayer: dreamMasterID } } },
      true,
    );
    await act(() => buttonIn(document, '同桌与世界观')!.click());

    const dialog = byId('mobile-table-info')!;
    const master = dialog.querySelectorAll('.tabletop-master-badge');
    const self = dialog.querySelectorAll('.tabletop-self-badge');
    expect(master).toHaveLength(1);
    expect(self).toHaveLength(1);
    expect(master[0]?.textContent).toBe('Master');
    expect(self[0]?.textContent).toBe('You');
    expect(master[0]?.closest('strong')?.textContent).toContain(players[dreamMasterID]!.nickname);
    expect(self[0]?.closest('strong')?.textContent).toContain(players[source.seat!]!.nickname);
    const masterRow = master[0]?.closest('.tabletop-mobile-seat-list > div');
    expect(masterRow?.querySelector('.player-avatar')?.getAttribute('data-master')).toBe('true');
    expect(masterRow?.querySelector('.tabletop-turn-label')?.textContent).toBe('ACTING');
  });
});
