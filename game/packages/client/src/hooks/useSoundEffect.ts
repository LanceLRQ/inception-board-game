// useSoundEffect - 读 useAudioStore 偏好 → 播放音效

import { useCallback, useEffect, useRef } from 'react';
import { getAudioManager, type SoundKey } from '../lib/audio.js';
import { useAudioStore } from '../stores/useAudioStore.js';

/** 返回一个稳定的 play(key) 函数，自动读当前音量/静音偏好 */
export function useSoundEffect(): (key: SoundKey) => void {
  return useCallback((key: SoundKey) => {
    const { volume, muted } = useAudioStore.getState();
    getAudioManager().play(key, { volume, muted });
  }, []);
}

/** 按事件编号播放一次，阶段、倒计时等重渲染不会重播。 */
export function useEventSound(key: SoundKey | null, eventId: string | number | null): void {
  const play = useSoundEffect();
  const previous = useRef<typeof eventId>(null);
  useEffect(() => {
    if (previous.current === eventId) return;
    previous.current = eventId;
    if (key !== null && eventId !== null) play(key);
  }, [key, eventId, play]);
}
