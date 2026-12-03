// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../../i18n';
import { getCardImageUrl } from '../../lib/cardImages';
import { getCardName } from '../../lib/cards';
import {
  AQUARIUS_COHERENCE,
  LUNA_FULL_MOON,
  type ActiveSkillContext,
  type ActiveSkillDescriptor,
} from '../../lib/activeSkills';
import { SkillStepForm } from './SkillStepForm';

const luna: ActiveSkillContext = {
  characterId: 'thief_luna_back',
  turnPhase: 'action',
  isHumanTurn: true,
  isAlive: true,
  humanLayer: 2,
  masterLayer: 3,
  hasPending: false,
  skillUsedThisTurn: {},
  hand: ['action_kick', 'action_shoot', 'action_kick'],
  faction: 'thief',
};

let root: Root;
const byId = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
const onInvoke = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  onInvoke.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function render(skill: ActiveSkillDescriptor, context: ActiveSkillContext) {
  act(() =>
    root.render(
      <SkillStepForm
        skill={skill}
        context={context}
        aliveTargetIds={[]}
        lostTargetIds={[]}
        nicknames={{}}
        onInvoke={onInvoke}
        onCancel={vi.fn()}
      />,
    ),
  );
}

it('技能手牌步骤保留可选索引，同名牌可以分别选中', () => {
  render(LUNA_FULL_MOON, luna);
  const first = byId('active-skill-step-card-0');
  const last = byId('active-skill-step-card-2');
  const next = byId('active-skill-step-next');
  expect(byId('active-skill-step-cards').contains(first)).toBe(true);
  expect(first.querySelector('img')?.getAttribute('src')).toBe(getCardImageUrl('action_kick'));
  act(() => first.querySelector('img')!.dispatchEvent(new Event('error')));
  expect(first.querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
  expect(first.textContent).toBe(getCardName('action_kick'));
  expect(byId('active-skill-step-card-1')).toBeNull();
  act(() => first.click());
  expect(first.getAttribute('aria-pressed')).toBe('true');
  expect(next.disabled).toBe(true);
  act(() => last.click());
  expect(last.getAttribute('aria-pressed')).toBe('true');
  expect(next.disabled).toBe(false);
  act(() => next.click());
  act(() => byId('active-skill-step-next').click());
  expect(onInvoke).toHaveBeenCalledWith(LUNA_FULL_MOON, [['action_kick', 'action_kick'], []]);
});

it('技能弃牌堆步骤保留牌名、数量、提示和点选即发动的行为', () => {
  render(AQUARIUS_COHERENCE, {
    ...luna,
    characterId: 'thief_aquarius',
    playedCards: ['action_shoot', 'action_shoot'],
    discardPile: ['action_kick', 'action_shoot', 'action_kick'],
  });
  const kick = byId('active-skill-step-discard-action_kick');
  const name = getCardName('action_kick');
  expect(byId('active-skill-step-discard').contains(kick)).toBe(true);
  expect(kick.querySelector('img')?.getAttribute('src')).toBe(getCardImageUrl('action_kick'));
  expect(kick.querySelector('[data-badge="count"]')?.textContent).toBe('×2');
  expect(kick.title).toBe(name);
  expect(byId('active-skill-step-discard-action_shoot')).toBeNull();
  act(() => kick.click());
  expect(onInvoke).toHaveBeenCalledWith(AQUARIUS_COHERENCE, ['action_kick']);
});
