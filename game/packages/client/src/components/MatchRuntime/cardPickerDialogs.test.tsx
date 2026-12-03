// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import '../../i18n';
import { getCardImageUrl } from '../../lib/cardImages';
import { getCardName } from '../../lib/cards';
import { buildFixtureScenario } from '../../match/fixtures/buildScenario';
import type { MatchSource } from '../../match/matchSource';
import { createFixtureSource } from '../../match/useFixtureMatchSource';
import { BlackSwanTourDialog } from '../BlackSwanTourDialog';
import { DreamTransitModeDialog } from '../DreamTransitModeDialog';
import { GraftResolverDialog } from '../GraftResolverDialog';
import { GravityPoolPickerDialog } from '../GravityPoolPickerDialog';
import { MasterNightmareDecisionDialog } from '../MasterNightmareDecisionDialog';
import { ReviveDialog } from '../ReviveDialog';
import { MatchDialogs } from './MatchDialogs';
import { useMatchController } from './useMatchController';

vi.mock('./useMatchAssets', () => ({
  useMatchAssets: () => ({ entry: null, background: null, entryDone: true }),
}));

const hand = ['action_shoot', 'action_dream_transit'];
const button = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
const art = (node: HTMLElement) => node.querySelector('img')?.getAttribute('src');
let root: Root;
const render = (node: ReactNode) => act(() => root.render(node));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it('复活显示手牌卡图，并保留密道代价的禁用状态和提示', () => {
  const onToggleCard = vi.fn();
  render(
    <ReviveDialog
      open
      mode="self"
      targets={[]}
      target={null}
      hand={hand}
      picked={[1]}
      required={1}
      onlyTransit
      eligible={[false, true]}
      canConfirm
      onPickTarget={vi.fn()}
      onToggleCard={onToggleCard}
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  const shoot = button('revive-card-0');
  const transit = button('revive-card-1');
  expect(shoot.closest('[data-testid="revive-cards"]')).not.toBeNull();
  expect(art(shoot)).toBe(getCardImageUrl(hand[0]));
  expect(shoot.disabled).toBe(true);
  expect(shoot.title).toBe('密道世界观下只能弃梦境穿梭剂');
  expect(shoot.getAttribute('aria-pressed')).toBe('false');
  expect(transit.getAttribute('aria-pressed')).toBe('true');
  act(() => {
    shoot.click();
    transit.click();
  });
  expect(onToggleCard.mock.calls).toEqual([[1]]);
});

it('嫁接为两张同名牌保留各自的位置和回牌顺序', () => {
  const onToggle = vi.fn();
  render(
    <GraftResolverDialog
      open
      hand={['action_shoot', 'action_shoot']}
      picked={[1, 0]}
      cardNameOf={() => '自定义牌名'}
      onToggle={onToggle}
      onConfirm={vi.fn()}
    />,
  );
  expect(art(button('graft-card-0'))).toBe(getCardImageUrl('action_shoot'));
  expect(button('graft-card-0').textContent).toBe('自定义牌名#2');
  expect(button('graft-card-1').textContent).toBe('自定义牌名#1');
  expect(button('graft-confirm').disabled).toBe(false);
  act(() => button('graft-card-1').click());
  expect(onToggle).toHaveBeenCalledWith(1);
});

it('万有引力保留牌名回调，点击卡图按钮时返回对应牌 ID', () => {
  const onPick = vi.fn();
  render(
    <GravityPoolPickerDialog
      open
      pool={hand}
      currentPicker="p1"
      viewerPlayerID="p1"
      nicknameOf={(id) => id}
      cardNameOf={(id) => `池牌 ${getCardName(id)}`}
      onPick={onPick}
    />,
  );
  const transit = button('grav-pool-1');
  expect(art(transit)).toBe(getCardImageUrl(hand[1]));
  expect(transit.textContent).toBe('池牌 梦境穿梭剂');
  expect(transit.hasAttribute('aria-pressed')).toBe(false);
  act(() => transit.click());
  expect(onPick).toHaveBeenCalledWith(hand[1]);
});

it('黑天鹅的卡面、分配文本和无障碍名称同步显示接收人', () => {
  const onTapCard = vi.fn();
  render(
    <BlackSwanTourDialog
      open
      deadlineSeconds={null}
      hand={hand}
      recipients={[{ id: 'p1', name: '玩家甲' }]}
      active="p1"
      assigned={['p1', null]}
      progress={{ done: 1, total: 2 }}
      canConfirm={false}
      onPickRecipient={vi.fn()}
      onTapCard={onTapCard}
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  const assigned = button('tour-card-0');
  expect(assigned.closest('[data-testid="tour-cards"]')).not.toBeNull();
  expect(art(assigned)).toBe(getCardImageUrl(hand[0]));
  expect(assigned.dataset.assigned).toBe('p1');
  expect(assigned.getAttribute('aria-label')).toBe('SHOOT，→ 玩家甲');
  expect(assigned.textContent).toContain('→ 玩家甲');
  expect(button('tour-card-1').dataset.assigned).toBe('');
  expect(button('tour-card-1').textContent).toContain('未分配');
  act(() => assigned.click());
  expect(onTapCard).toHaveBeenCalledWith(0);
});

it('穿梭剂的两个结算动作显示对应的原版卡图和按钮文案', () => {
  const onChoose = vi.fn();
  render(<DreamTransitModeDialog open onChoose={onChoose} onCancel={vi.fn()} />);
  const shoot = button('dream-mode-shoot');
  const transit = button('dream-mode-transit');
  expect(art(shoot)).toBe(getCardImageUrl(hand[0]));
  expect(art(transit)).toBe(getCardImageUrl(hand[1]));
  expect(shoot.textContent).toBe('以 SHOOT 结算');
  expect(transit.textContent).toBe('以 穿梭剂 结算');
  act(() => {
    shoot.click();
    transit.click();
  });
  expect(onChoose.mock.calls).toEqual([['shoot'], ['transit']]);
});

it('金库决策有梦魇时显示卡图与效果，缺少梦魇时隐藏预览', () => {
  const scenario = buildFixtureScenario('master-vault-echo');
  const view = scenario.view.G as MatchView;
  const layer = view.pendingVaultDecision!.layer;
  const makeMove = vi.fn();
  const show = (G: MatchView) =>
    render(
      <MasterNightmareDecisionDialog G={G} viewerPlayerID={scenario.seat} makeMove={makeMove} />,
    );
  show(view);
  const preview = document.querySelector<HTMLElement>('[data-testid="vault-decision-nightmare"]')!;
  expect(art(preview)).toBe(getCardImageUrl('nightmare_echo'));
  expect(preview.textContent).toContain('该层梦魇：回音萦绕');
  expect(preview.textContent).toContain('恢复该层所有原有心锁或在该层增加1个心锁');
  expect(button('vault-decision-nightmare-activate').disabled).toBe(false);

  show({
    ...view,
    layers: { ...view.layers, [layer]: { ...view.layers[layer]!, nightmareId: null } },
  });
  expect(document.querySelector('[data-testid="vault-decision-nightmare"]')).toBeNull();
  expect(button('vault-decision-nightmare-activate').disabled).toBe(true);
});

function DecreeHarness({ source }: { source: MatchSource }) {
  const controller = useMatchController(source);
  return (
    <>
      <button
        type="button"
        data-testid="play-shoot"
        onClick={() => controller.play.commit('action_shoot')}
      >
        SHOOT
      </button>
      <MatchDialogs controller={controller} />
    </>
  );
}

it('射手选目标时可用紧凑卡面附加和取消死亡宣言', () => {
  const scenario = buildFixtureScenario('skill-sagittarius');
  const view = scenario.view.G as MatchView;
  const decreeId = 'action_death_decree_3';
  const players = {
    ...view.players,
    [scenario.seat]: { ...view.players[scenario.seat]!, hand: ['action_shoot', decreeId] },
  } satisfies MatchView['players'];
  const source = createFixtureSource({
    ...scenario,
    view: { ...scenario.view, G: { ...view, players } },
  });
  render(<DecreeHarness source={source} />);
  act(() => button('play-shoot').click());
  const decree = button(`decree-${decreeId}`);
  expect(art(decree)).toBe(getCardImageUrl(decreeId));
  expect(decree.dataset.compact).toBe('true');
  expect(decree.getAttribute('aria-pressed')).toBe('false');
  act(() => decree.click());
  expect(decree.getAttribute('aria-pressed')).toBe('true');
  const clear = [
    ...decree.closest('[data-testid="decree-picker"]')!.querySelectorAll('button'),
  ].find((option) => option.textContent === '取消宣言')!;
  act(() => clear.click());
  expect(decree.getAttribute('aria-pressed')).toBe('false');
});
