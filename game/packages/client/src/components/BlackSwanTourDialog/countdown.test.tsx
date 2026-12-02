import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import { BlackSwanTourDialog } from './index';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: { seconds?: number }) =>
      key === 'match.deadline' ? `剩余 ${args?.seconds} 秒` : key,
  }),
}));
// 在服务端渲染时保留已打开弹层的内容，替代挂到 document.body 的 Portal。
vi.mock('../ui/dialog', async (original) => ({
  ...(await original<typeof import('../ui/dialog')>()),
  Dialog: ({ children }: { children: ReactNode }) => children,
  DialogTitle: 'h2',
  DialogDescription: 'p',
}));

it('黑天鹅分牌时显示剩余秒数，无截止时间时隐藏', () => {
  const dialog = (seconds: number | null) =>
    renderToStaticMarkup(
      <BlackSwanTourDialog
        open
        hand={[]}
        recipients={[]}
        active={null}
        assigned={[]}
        progress={{ done: 0, total: 0 }}
        canConfirm={false}
        deadlineSeconds={seconds}
        onPickRecipient={vi.fn()}
        onTapCard={vi.fn()}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
  expect(dialog(19)).toContain('剩余 19 秒');
  expect(dialog(0)).toContain('剩余 0 秒');
  expect(dialog(null)).not.toContain('剩余');
});
