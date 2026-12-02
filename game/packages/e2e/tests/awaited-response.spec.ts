// 轮到本人应答的待决状态：固定场景里操作界面出现、选项正确、点击后发出预期的 move。
//
// 固定场景里发出的 move 只记日志、不推进状态（日志频道 game/fixture），所以这里读控制台日志断言发出了什么。
// 两套布局都使用应答窗口；要选牌 / 分牌 / 选层的打开同一个应答弹窗（awaited-sheet）。
// 棋局、万有引力另复用选库和选牌弹窗。

import type { Page } from '@playwright/test';
import { test, expect, waitForAppReady } from './fixtures/index.js';

interface SentMove {
  move: string;
  args: unknown[];
}

/** 收集固定场景记下的 move 日志 */
function recordMoves(page: Page): SentMove[] {
  const sent: SentMove[] = [];
  page.on('console', (msg) => {
    if (!msg.text().includes('move dispatched')) return;
    void msg
      .args()[1]
      ?.jsonValue()
      .then((ctx: { move: string; args: unknown[] }) => {
        sent.push({ move: ctx.move, args: ctx.args });
      });
  });
  return sent;
}

async function openScene(page: Page, url: string): Promise<SentMove[]> {
  const sent = recordMoves(page);
  await page.goto(url);
  await waitForAppReady(page);
  await expect(page.getByTestId('runtime-stage')).toBeVisible({ timeout: 10_000 });
  return sent;
}

const panelOf = (page: Page) => page.getByTestId('awaited-window').and(page.getByRole('dialog'));
const action = (page: Page, id: string) => page.getByTestId(`awaited-action-${id}`);

/** 等日志里出现一条 move（日志经异步序列化，轮询等待） */
async function lastMove(sent: SentMove[], count: number): Promise<SentMove> {
  await expect.poll(() => sent.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(count);
  return sent[count - 1]!;
}

test.describe('固定场景 · 应答窗口', () => {
  test('缺省场景没有应答窗口', async ({ page }) => {
    await openScene(page, '/game/debug');
    await expect(panelOf(page)).toHaveCount(0);
  });

  test('被 SHOOT 的双鱼：可游离也可放弃，各发对应的 move', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=shoot');
    await expect(panelOf(page).getByRole('heading', { name: '被 SHOOT 瞄准' })).toBeVisible();
    await expect(action(page, 'evade')).toBeEnabled();
    await expect(action(page, 'evade')).toContainText('1');
    await expect(action(page, 'pass')).toBeEnabled();

    await action(page, 'evade').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondShootEvade', args: [] });
    await action(page, 'pass').click();
    expect(await lastMove(sent, 2)).toEqual({ move: 'respondShootPass', args: [] });
  });

  test('恐怖分子狂热：接受惩罚直接发；弃牌要先在弹窗里选一张', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=terrorist');
    await expect(panelOf(page).getByRole('heading', { name: '狂热' })).toBeVisible();

    await action(page, 'accept').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondTerroristAccept', args: [] });

    await action(page, 'discard').click();
    const sheet = page.getByTestId('awaited-sheet');
    await expect(sheet).toBeVisible();
    // 没选牌不能确认
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-card-1').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeEnabled();
    await page.getByTestId('awaited-sheet-confirm').click();
    const move = await lastMove(sent, 2);
    expect(move.move).toBe('respondTerroristDiscard');
    expect(move.args).toHaveLength(1);
    expect(typeof move.args[0]).toBe('string');
    await expect(sheet).toHaveCount(0);
  });

  test('天秤分牌：把牌切到第 2 份后确认，发两堆牌；返回不发任何 move', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=libra-split');
    await expect(panelOf(page).getByRole('heading', { name: '天秤 · 平衡' })).toBeVisible();

    await action(page, 'split').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    const total = await page.getByTestId('awaited-sheet-hand').locator('button').count();
    expect(total).toBeGreaterThan(0);

    await page.getByTestId('awaited-sheet-back').click();
    await expect(page.getByTestId('awaited-sheet')).toHaveCount(0);
    expect(sent).toHaveLength(0);

    await action(page, 'split').click();
    await page.getByTestId('awaited-card-0').click();
    await expect(page.getByTestId('awaited-pile-2')).not.toContainText('空');
    await page.getByTestId('awaited-sheet-confirm').click();
    const move = await lastMove(sent, 1);
    expect(move.move).toBe('resolveLibraSplit');
    const [pile1, pile2] = move.args as [string[], string[]];
    expect(pile2).toHaveLength(1);
    expect(pile1).toHaveLength(total - 1);
  });

  test('天秤挑一份：看得到两份内容，点哪份发哪份', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=libra-pick');
    await expect(panelOf(page).getByRole('heading', { name: '天秤 · 平衡' })).toBeVisible();

    await action(page, 'pick').click();
    await expect(page.getByTestId('awaited-pile-1')).toBeVisible();
    await expect(page.getByTestId('awaited-pile-2')).toBeVisible();
    await page.getByTestId('awaited-take-2').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'resolveLibraPick', args: ['pile2'] });
  });

  test('意念判官：两个骰值各标出结果，点哪个发哪个', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=sudger');
    await expect(panelOf(page).getByRole('heading', { name: '意念判官 · 定罪' })).toBeVisible();
    await expect(action(page, 'pick-a')).toContainText('1');
    await expect(action(page, 'pick-a')).toContainText('击杀');
    await expect(action(page, 'pick-b')).toContainText('4');
    await expect(action(page, 'pick-b')).toContainText('移动');

    await action(page, 'pick-b').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'resolveSudgerPick', args: ['B'] });
    await action(page, 'pick-a').click();
    expect(await lastMove(sent, 2)).toEqual({ move: 'resolveSudgerPick', args: ['A'] });
  });

  test('处女·完美：抽 2 张 / 不发动直接发；复活与传送要在弹窗里选完才能确认', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=virgo');
    await expect(panelOf(page).getByRole('heading', { name: '处女 · 完美' })).toBeVisible();

    await action(page, 'draw-two').click();
    expect(await lastMove(sent, 1)).toEqual({
      move: 'respondVirgoPerfect',
      args: ['draw_two'],
    });
    await action(page, 'skip').click();
    expect(await lastMove(sent, 2)).toEqual({ move: 'respondVirgoPerfect', args: ['skip'] });

    // 复活：列出所有已死亡的玩家，不限阵营（场景里一名盗梦者和梦主都已死亡）
    await expect(action(page, 'revive')).toBeEnabled();
    await action(page, 'revive').click();
    const targets = page.getByTestId('awaited-sheet-targets').locator('button');
    await expect(targets).toHaveCount(2);
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await targets.first().click();
    await page.getByTestId('awaited-sheet-confirm').click();
    const revive = await lastMove(sent, 3);
    expect(revive.move).toBe('respondVirgoPerfect');
    expect(revive.args[0]).toBe('revive');
    expect(revive.args[1]).toMatchObject({ targetID: expect.any(String) });

    // 传送：1-4 层任选
    await action(page, 'teleport').click();
    await expect(page.getByTestId('awaited-sheet-layers').locator('button')).toHaveCount(4);
    await page.getByTestId('awaited-layer-4').click();
    await page.getByTestId('awaited-sheet-confirm').click();
    expect(await lastMove(sent, 4)).toEqual({
      move: 'respondVirgoPerfect',
      args: ['teleport', { layer: 4 }],
    });
  });

  test('白羊·星尘：弃掉直接发；回音萦绕发动要选层与方式', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=aries');
    await expect(panelOf(page).getByRole('heading', { name: '白羊 · 星尘' })).toBeVisible();
    await expect(panelOf(page)).toContainText('回音萦绕');

    await action(page, 'discard').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'playAriesStardustDiscard', args: [] });

    await action(page, 'activate').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-layer-3').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-echo-add').click();
    await page.getByTestId('awaited-sheet-confirm').click();
    expect(await lastMove(sent, 2)).toEqual({
      move: 'playAriesStardustActivate',
      args: [{ targetLayer: 3, action: 'add' }],
    });
  });

  test('白羊·星尘（邪念瘟疫）：发动要先点名派发贿赂牌的盗梦者，也可以一个都不点名', async ({
    page,
  }) => {
    const sent = await openScene(page, '/game/debug?pending=aries-plague');
    await expect(panelOf(page).getByRole('heading', { name: '白羊 · 星尘' })).toBeVisible();
    await expect(panelOf(page)).toContainText('邪念瘟疫');

    await action(page, 'activate').click();
    const confirm = page.getByTestId('awaited-sheet-confirm');
    await expect(page.getByTestId('awaited-nm-plague')).toBeVisible();
    // 一个都不点名也可以确认
    await expect(confirm).toBeEnabled();
    const candidates = page.getByTestId(/^awaited-nm-plague-\d+$/);
    expect(await candidates.count()).toBeGreaterThanOrEqual(2);
    const first = candidates.first();
    const id = ((await first.getAttribute('data-testid')) ?? '').replace('awaited-nm-plague-', '');
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await confirm.click();
    expect(await lastMove(sent, 1)).toEqual({
      move: 'playAriesStardustActivate',
      args: [{ bribedTargets: [id] }],
    });

    // 固定场景不推进状态：弹窗再打开时草稿还在，取消点名后一个都不点名也能确认
    await action(page, 'activate').click();
    await candidates.first().click();
    await expect(candidates.first()).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('awaited-sheet-confirm').click();
    expect(await lastMove(sent, 2)).toEqual({
      move: 'playAriesStardustActivate',
      args: [{ bribedTargets: [] }],
    });
  });

  test('黑洞·吞噬：必须交一张手牌，没有放弃按钮；选定后才能确认，发 respondBlackHoleLevy', async ({
    page,
  }) => {
    const sent = await openScene(page, '/game/debug?pending=levy');
    await expect(panelOf(page).getByRole('heading', { name: '黑洞 · 吞噬' })).toBeVisible();
    await expect(panelOf(page)).toContainText('黑洞');
    await expect(action(page, 'give')).toBeEnabled();
    await expect(page.getByTestId(/^awaited-action-/)).toHaveCount(1);

    await action(page, 'give').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-card-2').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeEnabled();
    await page.getByTestId('awaited-sheet-confirm').click();
    const move = await lastMove(sent, 1);
    expect(move.move).toBe('respondBlackHoleLevy');
    expect(move.args).toHaveLength(1);
    expect(typeof move.args[0]).toBe('string');
  });

  test('达尔文·淘汰：手牌里含新抽的牌；刚好选 2 张才能确认，选的先后就是放回的顺序', async ({
    page,
  }) => {
    const sent = await openScene(page, '/game/debug?pending=darwin');
    await expect(panelOf(page).getByRole('heading', { name: '达尔文 · 淘汰' })).toBeVisible();
    await action(page, 'return').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    const confirm = page.getByTestId('awaited-sheet-confirm');
    const total = await page.getByTestId('awaited-sheet-hand').locator('button').count();
    expect(total).toBe(6);
    await expect(confirm).toBeDisabled();

    // 先选刚抽到的最后一张，再选第一张
    await page.getByTestId(`awaited-card-${total - 1}`).click();
    await expect(confirm).toBeDisabled();
    await page.getByTestId('awaited-card-0').click();
    await expect(confirm).toBeEnabled();
    await expect(page.getByTestId(`awaited-order-${total - 1}`)).toHaveText('1');
    await expect(page.getByTestId('awaited-order-0')).toHaveText('2');
    await expect(page.getByTestId('awaited-return-progress')).toContainText('2 / 2');
    // 已经选满 2 张：再点第三张不生效
    await page.getByTestId('awaited-card-1').click();
    await expect(page.getByTestId('awaited-order-1')).toHaveCount(0);
    await confirm.click();
    const forward = await lastMove(sent, 1);
    expect(forward.move).toBe('respondDarwinReturn');
    const [firstPick] = forward.args as [string[]];
    expect(firstPick).toHaveLength(2);

    // 固定场景不推进状态：弹窗再打开时草稿还在。再点已选的牌是取消，不是顶掉
    await action(page, 'return').click();
    await expect(page.getByTestId('awaited-order-0')).toHaveText('2');
    await page.getByTestId('awaited-card-0').click();
    await expect(page.getByTestId('awaited-order-0')).toHaveCount(0);
    await expect(confirm).toBeDisabled();
    await page.getByTestId('awaited-card-3').click();
    await expect(confirm).toBeEnabled();
    await expect(page.getByTestId('awaited-order-3')).toHaveText('2');
  });

  test('雅典娜·急智：可以放弃直接发 null；或在弹窗里从弃牌堆选一张再确认', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=athena');
    await expect(panelOf(page).getByRole('heading', { name: '雅典娜 · 急智' })).toBeVisible();
    await expect(panelOf(page)).toContainText('雅典娜');

    await action(page, 'pass').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondAthenaWit', args: [null] });

    await action(page, 'take').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    const confirm = page.getByTestId('awaited-sheet-confirm');
    await expect(confirm).toBeDisabled();
    const options = page.getByTestId('awaited-sheet-discard').locator('button');
    expect(await options.count()).toBeGreaterThanOrEqual(3);
    await options.nth(1).click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    const move = await lastMove(sent, 2);
    expect(move.move).toBe('respondAthenaWit');
    expect(move.args).toHaveLength(1);
    expect(typeof move.args[0]).toBe('string');
  });

  test('土星·律令（有同名牌）：不抵消直接发 null；抵消要在弹窗里选一张同名手牌再确认', async ({
    page,
  }) => {
    const sent = await openScene(page, '/game/debug?as=master&pending=saturn');
    await expect(panelOf(page).getByRole('heading', { name: '土星 · 律令' })).toBeVisible();
    await expect(panelOf(page)).toContainText('律令');
    await expect(action(page, 'counter')).toBeEnabled();
    await expect(action(page, 'pass')).toBeEnabled();

    await action(page, 'pass').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondSaturnDecree', args: [null] });

    await action(page, 'counter').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    const confirm = page.getByTestId('awaited-sheet-confirm');
    await expect(confirm).toBeDisabled();
    // 弹窗里只列同名的牌（场景里梦主只有一张 KICK）
    const options = page.getByTestId('awaited-sheet-hand').locator('button');
    await expect(options).toHaveCount(1);
    await options.first().click();
    await expect(confirm).toBeEnabled();
    await confirm.click();
    expect(await lastMove(sent, 2)).toEqual({
      move: 'respondSaturnDecree',
      args: ['action_kick'],
    });
  });

  test('土星·律令（没有同名牌）：窗口照样出现，抵消置灰并说明原因，只能不抵消', async ({
    page,
  }) => {
    const sent = await openScene(page, '/game/debug?as=master&pending=saturn-nomatch');
    await expect(panelOf(page).getByRole('heading', { name: '土星 · 律令' })).toBeVisible();
    await expect(action(page, 'counter')).toBeDisabled();
    await expect(panelOf(page)).toContainText('没有与之同名');
    await action(page, 'pass').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondSaturnDecree', args: [null] });
  });

  test('土星·律令（旁观的盗梦者）：没有应答界面，只提示在等梦主', async ({ page }) => {
    await openScene(page, '/game/debug?pending=saturn');
    await expect(panelOf(page)).toHaveCount(0);
    await expect(page.getByTestId('awaiting-notice').first()).toContainText('等待梦主应答');
  });

  test('应答窗口打开时仍保留舞台，页面没有报错', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openScene(page, '/game/debug?pending=virgo');
    await expect(panelOf(page)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('runtime-stage')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('固定场景 · 开库、击杀与射击应答', () => {
  test('棋局固定开库层，梦主可跳过或选择另一层', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?as=master&pending=chess');
    const panel = page.getByTestId('chess-transpose-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('vault-2')).toHaveCount(0);
    await expect(panel.getByTestId('chess-confirm')).toBeDisabled();
    await panel.getByRole('button', { name: '不发动' }).click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondChessTranspose', args: [] });
    await panel.getByTestId('vault-1').click();
    await panel.getByTestId('chess-confirm').click();
    expect(await lastMove(sent, 2)).toEqual({ move: 'respondChessTranspose', args: [2, 1] });
    await openScene(page, '/game/debug?pending=chess');
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('awaiting-notice')).toContainText('等待梦主应答');
  });

  test('万有引力轮到首座时，末座等待，只有首座可以选牌', async ({ page, context }) => {
    const sent = await openScene(page, '/game/debug?pending=gravity');
    const waiting = await context.newPage();
    await openScene(waiting, '/game/debug?pending=gravity-wait');
    await expect(waiting.getByTestId('gravity-pool-picker')).toHaveCount(0);
    await expect(waiting.getByTestId('awaiting-notice')).toContainText(/等待 .+ 挑牌/);
    await page.getByTestId('grav-pool-0').click();
    expect((await lastMove(sent, 1)).move).toBe('resolveGravityPick');
  });

  test('被击杀玩家按位置将两张同名手牌交出', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=kill-handover');
    await action(page, 'give').click();
    await page.getByTestId('awaited-card-0').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-card-4').click();
    await page.getByTestId('awaited-sheet-confirm').click();
    expect(await lastMove(sent, 1)).toEqual({
      move: 'respondKillHandover',
      args: [['action_shoot', 'action_shoot']],
    });
  });

  for (const skill of ['scorpius', 'taurus', 'soul-sculptor']) {
    test(`射手自己选择发动或跳过 ${skill}`, async ({ page }) => {
      const sent = await openScene(page, `/game/debug?pending=${skill}`);
      await action(page, 'pass').click();
      await action(page, 'activate').click();
      expect(await lastMove(sent, 1)).toEqual({ move: 'respondShootSkillChoice', args: [false] });
      expect(await lastMove(sent, 2)).toEqual({ move: 'respondShootSkillChoice', args: [true] });
    });
  }

  test('盗梦者只决定是否发动，梦主在参数表单中选择层和方式', async ({ page }) => {
    const sent = await openScene(page, '/game/debug?pending=nightmare-unlock');
    await action(page, 'activate').click();
    expect(await lastMove(sent, 1)).toEqual({ move: 'respondNightmareUnlock', args: ['activate'] });
    await action(page, 'discard').click();
    expect(await lastMove(sent, 2)).toEqual({ move: 'respondNightmareUnlock', args: ['discard'] });
    const master = await openScene(page, '/game/debug?as=master&pending=nightmare-echo');
    await action(page, 'choose').click();
    await expect(page.getByTestId('awaited-sheet-confirm')).toBeDisabled();
    await page.getByTestId('awaited-nm-echo-layer-3').click();
    await page.getByTestId('awaited-nm-echo-add').click();
    await page.getByTestId('awaited-sheet-confirm').click();
    expect(await lastMove(master, 1)).toEqual({
      move: 'resolveNightmareParams',
      args: [{ targetLayer: 3, action: 'add' }],
    });
  });
});
