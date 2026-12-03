// @vitest-environment jsdom
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchView } from '@icgame/game-engine';
import '../../../i18n';
import { getAudioManager } from '../../../lib/audio';
import { useAudioStore } from '../../../stores/useAudioStore';
import type { MatchController } from '../controllerTypes';
import { DiceGatePanel } from './DiceGatePanel';
import { MatchOutcome, MatchOutcomeSound } from './MatchOutcome';
import { MatchFx } from '../fx/MatchFx';
import { EMPTY_FX_QUEUE } from '../fx/fxQueue';
import type { FxCue } from '../fx/cues';
import { FxPlaybackContext } from '../fx/useFxPlayer';

let root: Root;
const play = () => vi.spyOn(getAudioManager(), 'play').mockImplementation(() => {});
function render(node: ReactNode) {
  act(() => root.render(<StrictMode>{node}</StrictMode>));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  useAudioStore.setState({ muted: false, volume: 0.7 });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function dicePanel(id?: number, reduced = false, dice = [2, 6], viewerSeat = '0') {
  const controller = {
    kind: 'fixture',
    viewerSeat,
    nicknameOf: (seat: string) => seat,
    view: {
      matchId: 'match',
      lastDiceRoll:
        id === undefined
          ? null
          : {
              id,
              purpose: 'shoot',
              by: '1',
              target: '0',
              rolls: [{ player: '0', dice }],
              settlement: { kind: 'shoot', settledRoll: 4, outcome: 'move' },
            },
    },
  } as unknown as MatchController;
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <DiceGatePanel controller={controller} />
    </MotionConfig>
  );
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}
const diceDialog = () => document.querySelector('[data-testid="dice-gate"]');
const points = () => diceDialog()?.querySelector('strong')?.textContent;

describe('掷骰揭点与音效', () => {
  it('参与者在对话框中滚动 850 毫秒后揭点，落定满 2600 毫秒收起', () => {
    vi.useFakeTimers();
    const sound = play();
    render(dicePanel());
    render(dicePanel(1));
    expect(diceDialog()?.getAttribute('role')).toBe('dialog');
    expect(sound.mock.calls).toEqual([['dice-start', { muted: false, volume: 0.7 }]]);
    expect(points()).toBeUndefined();
    expect(diceDialog()?.textContent).toContain('掷骰中…');
    expect(diceDialog()?.querySelector('[data-tone="hit"]')).toBeNull();

    advance(849);
    act(() => useAudioStore.setState({ muted: true, volume: 0.25 }));
    render(dicePanel(1));
    expect(points()).toBeUndefined();
    advance(1);
    expect(points()).toBe('2、6 点');
    expect(diceDialog()?.querySelector('[data-tone="hit"]')?.textContent).toContain('命中');
    expect(diceDialog()?.querySelector('.tabletop-dice-timer')).toBeNull();
    expect(sound.mock.calls[1]).toEqual(['dice-land', { muted: true, volume: 0.25 }]);
    advance(2599);
    expect(points()).toBe('2、6 点');
    advance(1);
    expect(diceDialog()).toBeNull();
    render(dicePanel(1));
    expect(sound).toHaveBeenCalledTimes(2);
  });

  it('减少动效时立即揭点且仅播放落地音', () => {
    vi.useFakeTimers();
    const sound = play();
    render(dicePanel(undefined, true));
    render(dicePanel(7, true));
    expect(points()).toBe('2、6 点');
    render(dicePanel(7));
    expect(points()).toBe('2、6 点');
    expect(sound.mock.calls.map(([key]) => key)).toEqual(['dice-land']);
    advance(2599);
    expect(points()).toBe('2、6 点');
    advance(1);
    expect(diceDialog()).toBeNull();
  });

  it('旁观者滚动 550 毫秒后揭点并显示进度条，落定满 1600 毫秒收起', () => {
    vi.useFakeTimers();
    play();
    render(dicePanel(1, false, [4], '3'));
    advance(549);
    expect(points()).toBeUndefined();
    expect(diceDialog()?.querySelector('.tabletop-dice-timer')).toBeNull();

    advance(1);
    expect(points()).toBe('4 点');
    expect(diceDialog()?.getAttribute('data-role')).toBe('observer');
    expect(diceDialog()?.matches('[role="dialog"]')).toBe(false);
    const timer = diceDialog()?.querySelector<HTMLElement>('.tabletop-dice-timer');
    expect(timer?.style.animationDuration).toBe('1600ms');
    advance(1599);
    expect(points()).toBe('4 点');
    advance(1);
    expect(diceDialog()).toBeNull();
  });

  it('减少动效时旁观者立即揭点，点击关闭立即收起', () => {
    vi.useFakeTimers();
    play();
    render(dicePanel(1, true, [4], '3'));
    expect(points()).toBe('4 点');
    expect(diceDialog()?.querySelector('.tabletop-dice-timer')).not.toBeNull();
    act(() => diceDialog()?.querySelector<HTMLButtonElement>('header button')?.click());
    expect(diceDialog()).toBeNull();
  });

  it('替换或提前收起正在滚动的结果会取消旧计时器', () => {
    vi.useFakeTimers();
    const sound = play();
    render(dicePanel());
    render(dicePanel(1));
    advance(500);
    render(dicePanel(2, false, [4]));
    advance(350);
    expect(points()).toBeUndefined();
    advance(500);
    expect(points()).toBe('4 点');
    render(dicePanel(3));
    act(() => diceDialog()?.querySelector<HTMLButtonElement>('header button')?.click());
    advance(3000);
    expect(sound.mock.calls.map(([key]) => key)).toEqual([
      'dice-start',
      'dice-start',
      'dice-land',
      'dice-start',
    ]);
  });

  it.each([
    ['0', false],
    ['1', false],
    ['2', false],
    ['3', true],
  ])('座位 %s 的旁观模式为 %s', (viewerSeat, spectator) => {
    const controller = {
      kind: 'fixture',
      viewerSeat,
      nicknameOf: (seat: string) => seat,
      view: {
        matchId: 'match',
        pendingDiceRoll: {
          id: 1,
          purpose: 'shoot',
          by: '0',
          target: '1',
          rollers: ['2'],
          rolled: [],
        },
      },
    } as unknown as MatchController;
    render(<DiceGatePanel controller={controller} />);
    expect(diceDialog()?.matches('[role="dialog"]')).toBe(!spectator);
    expect(diceDialog()?.textContent).toContain('按修正后的点数判定');
    expect(diceDialog()?.querySelector('[data-testid="dice-roll-button"]') !== null).toBe(
      viewerSeat === '2',
    );
  });

  it('心锁结算后紧接海啸闸门时，先展示本次心锁结论', () => {
    vi.useFakeTimers();
    play();
    const gate: MatchView['pendingDiceRoll'] = {
      id: 1,
      purpose: 'geminiSync',
      by: '0',
      target: null,
      rollers: ['0'],
      rolled: [],
    };
    const controller = (
      pendingDiceRoll: MatchView['pendingDiceRoll'],
      lastDiceRoll: MatchView['lastDiceRoll'],
    ) =>
      ({
        kind: 'fixture',
        viewerSeat: '0',
        nicknameOf: (seat: string) => seat,
        view: { matchId: 'match', pendingDiceRoll, lastDiceRoll },
      }) as unknown as MatchController;
    render(<DiceGatePanel controller={controller(gate, null)} />);
    render(
      <DiceGatePanel
        controller={controller(
          { ...gate, id: 2, purpose: 'tsunami', by: null },
          {
            id: 1,
            purpose: 'geminiSync',
            by: '0',
            target: null,
            rolls: [{ player: '0', dice: [5] }],
            settlement: { kind: 'heartLock', from: 2, to: 0 },
          },
        )}
      />,
    );
    advance(850);
    expect(diceDialog()?.textContent).toContain('心锁 2 → 0');
    advance(2600);
    expect(diceDialog()?.textContent).toContain('海啸');
  });
});

describe('终局音效', () => {
  it('已知结果挂载时只播放一次，换一局后可再次结算', () => {
    const sound = play();
    render(<MatchOutcomeSound key="first" viewerWon />);
    render(<MatchOutcomeSound key="first" viewerWon />);
    render(<MatchOutcomeSound key="next" viewerWon={false} />);
    expect(sound.mock.calls.map(([key]) => key)).toEqual(['victory', 'defeat']);
  });

  it.each([
    [true, 'victory'],
    [false, 'defeat'],
  ] as const)('己方获胜为 %s 时仅播放一次 %s', (viewerWon, expected) => {
    const sound = play();
    const client = new QueryClient();
    const outcome = (won: boolean | null) => (
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <MatchOutcomeSound viewerWon={won} />
          <MatchOutcome winner="thief" winReason={null} isRemote={false} />
        </QueryClientProvider>
      </MemoryRouter>
    );
    render(outcome(null));
    expect(sound).not.toHaveBeenCalled();
    render(outcome(viewerWon));
    const open = document.querySelector<HTMLButtonElement>('[data-testid="winner-banner"] button')!;
    act(() => open.click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    const close = document.querySelector<HTMLButtonElement>(
      '[role="dialog"] button[aria-label="关闭"]',
    )!;
    act(() => close.click());
    act(() => open.click());
    render(outcome(viewerWon));
    expect(sound.mock.calls).toEqual([[expected, { muted: false, volume: 0.7 }]]);
  });
});

describe('对局事件音效', () => {
  it('每个演出只发声一次，心锁仅在下降时发声，减少动效不影响音效', () => {
    const sound = play();
    const controller = {
      viewerSeat: '0',
      nicknameOf: (seat: string) => seat,
      turn: { isMine: false },
      winner: null,
    } as unknown as MatchController;
    const renderCue = (id: number, cue: FxCue) =>
      render(
        <MotionConfig reducedMotion="always">
          <FxPlaybackContext.Provider
            value={{ ...EMPTY_FX_QUEUE, playing: { id, cue, durationMs: 500 } }}
          >
            <MatchFx controller={controller} straddle={false} />
          </FxPlaybackContext.Provider>
        </MotionConfig>,
      );
    renderCue(1, { kind: 'draw', player: '0', count: 2, cards: null });
    renderCue(2, { kind: 'play', player: '1', card: 'action_kick' });
    renderCue(2, { kind: 'play', player: '1', card: 'action_kick' });
    renderCue(3, { kind: 'lock', layer: 1, from: 1, to: 2 });
    renderCue(4, { kind: 'lock', layer: 1, from: 2, to: 0 });
    renderCue(5, { kind: 'vault', layer: 1, content: 'coin' });
    renderCue(6, { kind: 'died', player: '1', layer: 1 });
    expect(sound.mock.calls.map(([key]) => key)).toEqual([
      'card-draw',
      'card-play',
      'heart-lock',
      'vault-open',
      'player-died',
    ]);
  });

  it('只有轮到本人时响一次，阶段变化沿用同一回合提示', () => {
    const sound = play();
    const nicknameOf = (seat: string) => seat;
    const showTurn = (number: number, isMine: boolean, phase: string) => {
      const controller = {
        view: { matchId: 'a' },
        viewerSeat: '0',
        nicknameOf,
        turn: { number, isMine, phase },
        winner: null,
        response: { awaited: null },
      } as unknown as MatchController;
      render(<MatchFx controller={controller} straddle={false} />);
    };
    showTurn(1, false, 'draw');
    showTurn(2, true, 'draw');
    showTurn(2, true, 'action');
    showTurn(3, false, 'draw');
    act(() => useAudioStore.setState({ muted: true, volume: 0.25 }));
    showTurn(4, true, 'draw');
    expect(sound.mock.calls).toEqual([
      ['turn-start', { muted: false, volume: 0.7 }],
      ['turn-start', { muted: true, volume: 0.25 }],
    ]);
  });

  it('只提示本人需要应答的新窗口，其他人掷骰与倒计时重渲染不发声', () => {
    const sound = play();
    const show = (id: number, mine: boolean) => {
      const controller = {
        view: { matchId: 'a', pendingDiceRoll: { id } },
        viewerSeat: '0',
        turn: { number: 1, isMine: false, awaiting: { mine } },
        winner: null,
        response: { awaited: null },
      } as unknown as MatchController;
      render(<MatchFx controller={controller} straddle={false} />);
    };
    show(1, false);
    expect(sound).not.toHaveBeenCalled();
    show(1, true);
    show(1, true);
    show(2, true);
    expect(sound.mock.calls.map(([key]) => key)).toEqual(['response-alert', 'response-alert']);
  });
});
