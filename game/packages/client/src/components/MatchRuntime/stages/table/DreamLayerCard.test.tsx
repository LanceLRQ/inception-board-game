// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../../../i18n';
import { getCardImageUrl } from '../../../../lib/cardImages';
import type { BoardLayer } from '../../model/boardModel';
import { DreamLayerCard } from './DreamLayerCard';

const hidden = [
  { id: 'first', opened: false, contentType: 'hidden', face: 'vault_back' },
  { id: 'second', opened: false, contentType: 'hidden', face: 'vault_back' },
] as const satisfies BoardLayer['vaults'];
const gold = { ...hidden[1], opened: true, contentType: 'coin', face: 'vault_gold' } as const;
const secret = { ...hidden[0], opened: true, contentType: 'secret', face: 'vault_secret' } as const;
const row: BoardLayer = {
  layer: 1,
  dreamCardId: 'dream_1',
  heartLock: 2,
  vaults: hidden,
  occupants: [],
  nightmare: null,
  hasViewer: true,
  unlocking: false,
};

let root: Root;
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const layer = () => byId('layer-row-1');
const backArt = () => layer().querySelector('.tabletop-layer-back img')?.getAttribute('src');

function render(data: BoardLayer) {
  act(() =>
    root.render(
      <StrictMode>
        <DreamLayerCard row={data} focus={false} onFocus={() => {}} onOpenCard={() => {}} />
      </StrictMode>,
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('梦境层的金库', () => {
  it('金库均未公开时从正面开始', () => {
    render(row);
    expect(layer().dataset.flipped).toBe('false');
    expect(byId('layer-focus-1').getAttribute('aria-pressed')).toBe('false');
  });

  it('新公开第二座金库时翻面到对应金币卡，并保留层号角标', () => {
    render(row);
    render({ ...row, vaults: [hidden[0], gold] });
    expect(layer().dataset.flipped).toBe('true');
    expect(backArt()).toBe(getCardImageUrl('vault_gold'));
    expect(layer().querySelector('.tabletop-layer-badge')?.textContent).toBe('第 1 层');
  });

  it('进入对局时已经公开的金库直接显示卡面', () => {
    render({ ...row, vaults: [secret, hidden[1]] });
    expect(layer().dataset.flipped).toBe('true');
    expect(backArt()).toBe(getCardImageUrl('vault_secret'));
  });

  it('手机牌面也显示已公开的金库，可以点层牌返回正面', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    render({ ...row, vaults: [secret, hidden[1]] });
    expect(layer().dataset.flipped).toBe('true');
    act(() => byId('layer-focus-1').click());
    expect(layer().dataset.flipped).toBe('false');
  });

  it('手动翻回后保持正面，直到另一座金库公开', () => {
    render({ ...row, vaults: [hidden[0], gold] });
    act(() => byId('layer-focus-1').click());
    render({ ...row, heartLock: 1, vaults: [{ ...hidden[0] }, { ...gold }] });
    expect(layer().dataset.flipped).toBe('false');
    render({ ...row, vaults: [secret, gold] });
    expect(layer().dataset.flipped).toBe('true');
    expect(backArt()).toBe(getCardImageUrl('vault_secret'));
  });

  it('只在状态按钮中提示未公开的金币和机密', () => {
    render({
      ...row,
      vaults: [
        { ...hidden[0], contentType: 'coin' },
        { ...hidden[1], contentType: 'secret' },
      ],
    });
    expect(layer().dataset.flipped).toBe('false');
    expect(byId('vault-thumb-first').textContent).toContain('金币（仅你可见）');
    expect(byId('vault-thumb-second').textContent).toContain('机密（仅你可见）');
    expect(byId('vault-thumb-first').querySelector('svg')).not.toBeNull();
    expect(byId('vault-thumb-second').querySelector('svg')).not.toBeNull();
  });
});

describe('梦境层的占位者', () => {
  const occupants = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    name: `玩家 ${i}`,
    isSelf: i === 10,
    isCurrent: i === 11,
    isMaster: i === 9,
    characterId: null,
    characterName: null,
  }));

  it('十人同层时保留每个头像的定位契约', () => {
    render({ ...row, occupants: occupants.slice(2) });
    expect(layer().querySelectorAll('[data-testid^="occupant-"]')).toHaveLength(10);
    expect(byId('occupant-10').hasAttribute('data-highlighted')).toBe(true);
    expect(byId('occupant-11').hasAttribute('data-current')).toBe(true);
  });

  it('超出头像容量时保留梦主、本人和行动者，并提供完整名单', () => {
    render({ ...row, occupants });
    expect(byId('occupant-10')).not.toBeNull();
    expect(byId('occupant-11')).not.toBeNull();
    expect(byId('occupant-9')?.dataset.master).toBe('true');
    expect(byId('occupant-9').querySelector('.player-avatar-master svg')).not.toBeNull();
    expect(byId('occupant-11').hasAttribute('data-master')).toBe(false);
    const overflow = layer().querySelector('.tabletop-occupant-overflow');
    expect(overflow?.textContent).toBe('+3');
    const names = occupants.map((occupant) => occupant.name).join('、');
    expect(overflow?.getAttribute('aria-label')).toContain(names);
    expect(overflow?.getAttribute('title')).toContain(names);
  });

  it('梦主行动时头像同时显示皇冠和圆点，Tooltip 按顺序注明身份和行动状态', async () => {
    render({
      ...row,
      occupants: [
        { ...occupants[9]!, isCurrent: true, characterId: 'dm_midsummer', characterName: '盛夏' },
      ],
    });
    const avatar = byId('occupant-9');
    expect(avatar.querySelector('.player-avatar-master')).not.toBeNull();
    expect(avatar.querySelector('.player-avatar-dot')).not.toBeNull();
    await act(() => avatar.focus());
    expect(document.querySelector('[data-slot="tooltip-content"][data-open]')?.textContent).toBe(
      '玩家 9 · 盛夏 · 梦主 · 行动中',
    );
  });
});

describe('梦境层状态提示', () => {
  it('心锁变化时重播脉冲，普通重渲染不重播，归零仍翻到开启的金库', () => {
    render(row);
    const die = () => layer().querySelector('.tabletop-layer-die');
    expect(die()?.classList.contains('tabletop-layer-die-pulse')).toBe(false);
    render({ ...row, heartLock: 1 });
    const pulsing = die();
    expect(pulsing?.classList.contains('tabletop-layer-die-pulse')).toBe(true);
    render({ ...row, heartLock: 1, hasViewer: false });
    expect(die()).toBe(pulsing);
    render({ ...row, heartLock: 0, vaults: [hidden[0], gold] });
    expect(die()).not.toBe(pulsing);
    expect(die()?.classList.contains('tabletop-layer-die-pulse')).toBe(true);
    expect(layer().dataset.flipped).toBe('true');
  });

  it('本人所在层在正面和金库翻面都显示角标，离开后清除', () => {
    render(row);
    expect(layer().textContent).toContain('你在此层');
    render({ ...row, vaults: [gold] });
    expect(layer().dataset.flipped).toBe('true');
    expect(layer().textContent).toContain('你在此层');
    render({ ...row, hasViewer: false, vaults: [gold] });
    expect(layer().textContent).not.toContain('你在此层');
  });

  it('提供带当前点数的心锁提示，归零时改为已破锁语义和图标', () => {
    render({ ...row, heartLock: 4 });
    const die = () => layer().querySelector('.tabletop-layer-die');
    expect(die()?.getAttribute('title')).toBe('心锁 4');
    expect(die()?.getAttribute('aria-label')).toBe('心锁 4');
    render({ ...row, heartLock: 0 });
    expect(die()?.getAttribute('title')).toBe('心锁已破');
    expect(die()?.getAttribute('aria-label')).toBe('心锁已破');
    expect(die()?.querySelector('svg')).not.toBeNull();
  });
});
