// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '@/i18n';
import { api } from '@/lib/api';
import { identityApi } from '@/lib/identityApi';
import { FINGERPRINT_CONSENT_KEY, readFingerprintConsent } from '@/lib/privacyConsent';
import { roomApi } from '@/lib/roomApi';
import { useIdentityStore } from '@/stores/useIdentityStore';
import { AccountSection } from '../Settings/AccountSection';
import Lobby from './index';

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  localStorage.setItem('icgame-token', 'token');
  useIdentityStore.getState().setIdentity('me', 'token', '玩家');
  vi.spyOn(identityApi, 'me').mockResolvedValue({
    playerId: 'me',
    nickname: '玩家',
    avatarSeed: '1',
    locale: 'zh-CN',
  });
  vi.spyOn(identityApi, 'registerFingerprint').mockResolvedValue();
  vi.spyOn(roomApi, 'listPublicRooms').mockResolvedValue({ data: [], nextCursor: null });
  vi.spyOn(api, 'get').mockResolvedValue({ status: 'idle' });
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function mount(path = '/lobby') {
  await act(() =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <QueryClientProvider client={client}>
          <Routes>
            <Route path="/lobby" element={<Lobby />} />
            <Route path="/settings" element={<AccountSection />} />
            <Route path="/room/:code" element={<p>已进入好友房</p>} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  );
  if (path === '/lobby') {
    await act(async () => {
      await vi.waitFor(() =>
        expect(client.getQueryData(['matchmaking', 'me'])).toEqual({ status: 'idle' }),
      );
    });
  }
}

function button(label: string) {
  return Array.from(container.querySelectorAll('button')).find(
    (node) => node.textContent === label,
  )!;
}

it('首次进入大厅先显示用途，接受后立即登记并保存选择', async () => {
  await mount();
  expect(container.textContent).toContain('反作弊与使用须知');
  expect(readFingerprintConsent()).toBeNull();
  expect(identityApi.registerFingerprint).not.toHaveBeenCalled();
  await act(() => button('同意并启用匹配').click());
  expect(readFingerprintConsent()).toBe('accepted');
  expect(identityApi.registerFingerprint).toHaveBeenCalledExactlyOnceWith('token');
  expect(container.textContent).not.toContain('反作弊与使用须知');
});

it('拒绝后仍可创建带自选房规的好友房', async () => {
  const create = vi.spyOn(roomApi, 'createRoom').mockResolvedValue({
    id: 'room',
    code: 'ABC123',
    ownerPlayerId: 'me',
    maxPlayers: 6,
    currentPlayers: 1,
    status: 'waiting',
  });
  await mount();
  await act(() => button('暂不启用（仅玩好友房）').click());
  expect(readFingerprintConsent()).toBe('declined');
  const options = container.querySelectorAll<HTMLInputElement>('details input[type="checkbox"]');
  const ex = Array.from(options).find((input) =>
    input.parentElement?.textContent?.includes('移形换影'),
  )!;
  const expansion = Array.from(options).find((input) =>
    input.parentElement?.textContent?.includes('扩展角色'),
  )!;
  expect([ex.checked, expansion.checked]).toEqual([false, false]);
  await act(() => {
    ex.click();
    expansion.click();
  });
  await act(() => button('创建房间').click());
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ playerId: 'me' }),
    expect.objectContaining({ exCardsEnabled: true, expansionEnabled: true }),
  );
  expect(container.textContent).toContain('已进入好友房');
  expect(identityApi.registerFingerprint).not.toHaveBeenCalled();
});

it('已拒绝时可以直接输入房间码加入，整个流程不登记指纹', async () => {
  localStorage.setItem(FINGERPRINT_CONSENT_KEY, 'declined');
  const join = vi.spyOn(roomApi, 'joinRoom').mockResolvedValue({
    id: 'room',
    code: 'ABC123',
    ownerPlayerId: 'friend',
    maxPlayers: 6,
    status: 'waiting',
    ruleVariant: 'classic',
    players: [],
  });
  await mount();
  expect(container.textContent).not.toContain('反作弊与使用须知');
  const code = container.querySelector<HTMLInputElement>('#lobby-joinCode')!;
  await act(() => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(code, 'abc123');
    code.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(() => button('加入').click());
  expect(join).toHaveBeenCalledWith('ABC123', expect.objectContaining({ playerId: 'me' }));
  expect(container.textContent).toContain('已进入好友房');
  expect(identityApi.registerFingerprint).not.toHaveBeenCalled();
});

it('拒绝后发起快速匹配会重新询问，接受才继续按所选人数排队', async () => {
  localStorage.setItem(FINGERPRINT_CONSENT_KEY, 'declined');
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ status: 'queued', playerCount: 7, ticketId: 1 });
  await mount();
  const size = container.querySelector<HTMLSelectElement>('#lobby-quick-size')!;
  await act(() => {
    size.value = '7';
    size.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(() => button('开始匹配').click());
  expect(document.activeElement?.textContent).toBe('反作弊与使用须知');
  expect(identityApi.registerFingerprint).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
  await act(() => button('同意并启用匹配').click());
  expect(readFingerprintConsent()).toBe('accepted');
  expect(identityApi.registerFingerprint).toHaveBeenCalledWith('token');
  expect(post).toHaveBeenCalledExactlyOnceWith('/matchmake', { playerCount: 7 });
});

it('设置页区分尚未决定、启用和撤回，下次进入大厅仍尊重选择', async () => {
  vi.spyOn(identityApi, 'recoveryStatus').mockResolvedValue({ hasCode: false, createdAt: null });
  await mount('/settings');
  const toggle = container.querySelector<HTMLInputElement>('[role="switch"]')!;
  expect(container.textContent).toContain('尚未选择');
  expect(toggle.checked).toBe(false);
  await act(() => toggle.click());
  expect(readFingerprintConsent()).toBe('accepted');
  expect(toggle.checked).toBe(true);
  await act(() => toggle.click());
  expect(readFingerprintConsent()).toBe('declined');
  expect(toggle.checked).toBe(false);
  await act(() => root.unmount());
  root = createRoot(container);
  await mount();
  expect(identityApi.registerFingerprint).not.toHaveBeenCalled();
});
