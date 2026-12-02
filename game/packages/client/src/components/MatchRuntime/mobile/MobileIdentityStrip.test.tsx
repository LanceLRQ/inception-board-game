// @vitest-environment jsdom
import type { MatchView } from '@icgame/game-engine';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { buildFixtureScenario } from '../../../match/fixtures/buildScenario';
import { adaptViewToStage } from '../model/viewAdapter';
import { MobileIdentityStrip } from './MobileIdentityStrip';

it('角色与世界观各自打开正确的原卡，梦主本人也有身份标记', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const { view, seat } = buildFixtureScenario('tabletop-normal');
  const state = adaptViewToStage({ G: view.G as MatchView, ctx: view.ctx, humanPlayerID: seat })!;
  const onOpenCard = vi.fn();
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(() => root.render(<MobileIdentityStrip state={state} onOpenCard={onOpenCard} />));
    const [self, world] = host.querySelectorAll('button');
    expect(self!.textContent).toBe('你：空间女王');
    expect(world!.textContent).toBe('世界观：盛夏');
    self!.click();
    world!.click();
    expect(onOpenCard.mock.calls).toEqual([['thief_space_queen'], ['dm_midsummer']]);

    const master = { ...state, viewerID: state.dreamMasterID };
    await act(() => root.render(<MobileIdentityStrip state={master} onOpenCard={onOpenCard} />));
    expect(self!.textContent).toBe('你（梦主）：盛夏');
  } finally {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
