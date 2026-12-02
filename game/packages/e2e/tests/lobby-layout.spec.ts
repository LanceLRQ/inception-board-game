import { test, expect } from './fixtures/index.js';
import { API_BASE, mockLobbyAndSettings, mockRoomSession } from './fixtures/roomSession.js';
import { expectNoHorizontalOverflow } from './fixtures/responsive.js';

for (const width of [1440, 768, 390]) {
  test(`${width}px：大厅与设置的页面外沿、标题和内容起点对齐`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockLobbyAndSettings(page);

    const positions = async (path: string, ready: RegExp) => {
      await page.goto(path);
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { name: ready, level: 2 })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expectNoHorizontalOverflow(page);
      return main.getByRole('heading', { level: 1 }).evaluate((title) => {
        const header = title.parentElement!;
        const outer = header.parentElement!.getBoundingClientRect();
        const heading = title.getBoundingClientRect();
        const content = header.nextElementSibling!.getBoundingClientRect();
        return {
          外沿左侧: outer.left,
          外沿右侧: outer.right,
          标题左侧: heading.left,
          标题顶部: heading.top,
          内容左侧: content.left,
          内容顶部: content.top,
        };
      });
    };

    const lobby = await positions('/lobby', /加入房间|Join Room/i);
    const settings = await positions('/settings', /音效|Sound/);
    for (const edge of Object.keys(lobby) as (keyof typeof lobby)[]) {
      expect(settings[edge], `${width}px ${edge}`).toBeCloseTo(lobby[edge], 0);
    }
  });
}

test('手机首屏可用房间码加入，键盘回车也能提交', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockRoomSession(page);
  await page.route(`${API_BASE}/matchmake`, (route) => route.fulfill({ json: { status: 'idle' } }));
  await page.goto('/lobby');
  const code = page.locator('#lobby-joinCode');
  await expect(code).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('lobby-join')).toBeInViewport({ ratio: 1 });
  await code.fill('abc234');
  await code.press('Enter');
  await expect(page.getByTestId('room-leave')).toBeVisible();
});

test('匹配排队时禁用加入和建房，取消后恢复', async ({ page }) => {
  await mockRoomSession(page);
  await page.route(`${API_BASE}/matchmake*`, (route) =>
    route.fulfill({
      json:
        route.request().method() === 'DELETE'
          ? { status: 'idle' }
          : { status: 'queued', playerCount: 4, ticketId: 1 },
    }),
  );
  await page.goto('/lobby');
  await page.locator('#lobby-joinCode').fill('ABC234');
  const cancel = page.getByRole('button', { name: /取消匹配|Cancel Search/ });
  await expect(cancel).toBeVisible();
  await expect(page.getByTestId('lobby-join')).toBeDisabled();
  await expect(page.getByTestId('lobby-create')).toBeDisabled();
  await cancel.click();
  await expect(page.getByTestId('lobby-join')).toBeEnabled();
  await expect(page.getByTestId('lobby-create')).toBeEnabled();
});
