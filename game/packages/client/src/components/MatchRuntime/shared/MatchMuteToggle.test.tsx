// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import '../../../i18n';
import { AUDIO_STORAGE_KEY, useAudioStore } from '../../../stores/useAudioStore';
import { MatchMuteToggle } from './MatchMuteToggle';

it('顶栏与设置共享静音偏好，按钮有可读名称并保持按下状态', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    act(() => root.render(<MatchMuteToggle />));
    const toggle = host.querySelector('button')!;
    expect(toggle.getAttribute('aria-label')).toBe('对局音效静音');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    act(() => toggle.click());
    expect(useAudioStore.getState().muted).toBe(true);
    expect(JSON.parse(localStorage.getItem(AUDIO_STORAGE_KEY)!)).toMatchObject({ muted: true });
    act(() => useAudioStore.getState().setMuted(false));
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  } finally {
    act(() => root.unmount());
    localStorage.removeItem(AUDIO_STORAGE_KEY);
    vi.unstubAllGlobals();
  }
});
