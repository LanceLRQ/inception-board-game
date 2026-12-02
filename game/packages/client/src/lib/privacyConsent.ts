import { useSyncExternalStore } from 'react';

export type FingerprintDecision = 'accepted' | 'declined';
export const FINGERPRINT_CONSENT_KEY = 'ico:privacy:fingerprint-consent';
let sessionDecision: FingerprintDecision | null = null;

export function readFingerprintConsent(): FingerprintDecision | null {
  if (sessionDecision) return sessionDecision;
  try {
    const value = localStorage.getItem(FINGERPRINT_CONSENT_KEY);
    return value === 'accepted' || value === 'declined' ? value : null;
  } catch {
    return null;
  }
}

export function setFingerprintConsent(decision: FingerprintDecision) {
  try {
    localStorage.setItem(FINGERPRINT_CONSENT_KEY, decision);
    sessionDecision = null;
  } catch {
    // 存储不可用时，仍然尊重本次页面会话中的选择。
    sessionDecision = decision;
  }
  window.dispatchEvent(new Event(FINGERPRINT_CONSENT_KEY));
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(FINGERPRINT_CONSENT_KEY, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(FINGERPRINT_CONSENT_KEY, notify);
  };
}

export function useFingerprintConsent() {
  return useSyncExternalStore(subscribe, readFingerprintConsent, () => null);
}
