// shouldShowFlipButton 纯函数测试

import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';

// 替换掉 cardImages.hasCardBackImage 的实际实现，避免依赖 manifest
vi.mock('../../lib/cardImages', () => ({
  getCardImageUrl: () => 'mock-front.webp',
  getCardBackImageUrl: (id: string) => (id === 'twin_card' ? 'mock-back.webp' : undefined),
  hasCardBackImage: (id: string | null | undefined) => id === 'twin_card',
}));

vi.mock('../ui/dialog', () => ({
  Dialog: ({ children }: { children: ReactNode }) => children,
}));

import { CardDetailModal, shouldShowFlipButton } from './index.js';

describe('shouldShowFlipButton', () => {
  it('cardId=null 返回 false', () => {
    expect(shouldShowFlipButton(null)).toBe(false);
    expect(shouldShowFlipButton(null, true)).toBe(false);
  });

  it('单面卡返回 false', () => {
    expect(shouldShowFlipButton('single_card' as never)).toBe(false);
  });

  it('双面卡未禁用：返回 true', () => {
    expect(shouldShowFlipButton('twin_card' as never)).toBe(true);
    expect(shouldShowFlipButton('twin_card' as never, false)).toBe(true);
  });

  it('双面卡 disableFlip=true：返回 false', () => {
    expect(shouldShowFlipButton('twin_card' as never, true)).toBe(false);
  });
});

it('技能覆盖完整时，阿波罗与梦主的牌面均不显示未实装提示', () => {
  const card = (cardId: string) =>
    renderToStaticMarkup(createElement(CardDetailModal, { cardId, onClose: vi.fn() }));
  expect(card('thief_apollo')).not.toContain('暂未实装');
  expect(card('dm_midsummer')).not.toContain('暂未实装');
});
