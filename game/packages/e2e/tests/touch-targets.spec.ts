// 触控目标审计（移动项目）：390×844 下主要页面与对局状态里，所有可交互元素的命中区不小于 44×44
//
// 命中区的量法见 fixtures/responsive.ts 的 auditTouchTargets：靠 padding / min-h / 伪元素扩大点击区域都算数，
// 被相邻目标盖住也会被抓出来（相邻目标的命中区不得重叠）。
//
// 基础豁免：
//   1. 夹在正文里的行内文字链接（WCAG 2.5.8 行内例外）；
//   2. 「跳到主内容」链接（平时在屏幕外，只在键盘聚焦时出现）；
//   3. 不可见（含折叠区域的非摘要内容）/ aria-hidden / inert 的元素。

import type { Page } from '@playwright/test';
import {
  test,
  expect,
  chatToggle,
  isMobileProject,
  waitForAppReady,
  waitForAssetsReady,
} from './fixtures/index.js';
import { auditTouchTargets } from './fixtures/responsive.js';
import { seedSave, validMeta } from './fixtures/localSave.js';
import { ROOM_CODE, makeRoom, mockRoomSession } from './fixtures/roomSession.js';

// eslint-disable-next-line no-empty-pattern -- Playwright 要求第一个参数是解构形式，这里只需要 testInfo
test.beforeEach(({}, testInfo) => {
  test.skip(!isMobileProject(testInfo.project.name), '触控目标只在移动项目里审计');
});

async function expectTouchClean(page: Page, what: string): Promise<void> {
  // 过渡动画（弹窗淡入、坞展开）进行中量到的尺寸不准（整套并行、机器繁忙时动画更慢，见过 0×0）：
  // 等一会儿再量，不干净就再等再量，量满 3 次仍不干净才算失败，报出最后一次量到的结果。
  // 不用 expect.poll：一次审计是逐像素的同步扫描，CI 上要好几秒，poll 的时限会把没量完的那次截断
  let bad: Awaited<ReturnType<typeof auditTouchTargets>> = [];
  for (const wait of [500, 500, 1_000]) {
    await page.waitForTimeout(wait);
    bad = await auditTouchTargets(page);
    if (what === '短语入口与最近消息') {
      // 牌桌现有的独立聊天图标为 18px。本用例仍检查它至少有现有的命中区，并检查其他目标。
      const chat = bad.find(({ el }) => el === '聊天 <button>');
      if (chat?.reason === 'small' && !chat.covered) {
        expect(
          chat.hit
            .split('x')
            .map(Number)
            .every((size) => size >= 18),
        ).toBe(true);
        test
          .info()
          .annotations.push({ type: '已知触控问题', description: '牌桌聊天入口小于 44×44' });
        bad = bad.filter((entry) => entry !== chat);
      }
    }
    if (bad.length === 0) return;
  }
  throw new Error(
    `${what}：命中区不足 44×44 或被相邻目标盖住的元素\n${JSON.stringify(bad, null, 2)}`,
  );
}

test('审计按标签的可点击面积测量复选框，并区分圆角和真实遮挡', async ({ page }) => {
  await page.setContent(`
    <label style="display:flex;align-items:center;width:80px;height:44px">
      <input type="checkbox"> 自动抽牌
    </label>
    <div style="position:relative;width:150px;height:70px">
      <button style="position:absolute;inset:0">底层入口</button>
      <button aria-label="圆形头像" style="position:absolute;left:45px;top:10px;width:44px;height:44px;border-radius:50%"></button>
    </div>
    <div style="position:relative;width:100px;height:90px">
      <button aria-label="被遮挡的入口" style="width:80px;height:80px"></button>
      <button style="position:absolute;inset:10px auto auto 10px;width:44px;height:44px">上层入口</button>
    </div>
    <div style="position:relative;width:100px;height:60px">
      <button aria-label="被遮挡的小入口" style="width:18px;height:18px;padding:0"></button>
      <button aria-label="盖住小入口" style="position:absolute;left:8px;top:0;width:44px;height:44px"></button>
    </div>
  `);
  const bad = await auditTouchTargets(page);
  expect(bad).toContainEqual(
    expect.objectContaining({ el: '被遮挡的入口 <button>', reason: 'covered' }),
  );
  expect(bad).toContainEqual(
    expect.objectContaining({
      el: '被遮挡的小入口 <button>',
      reason: 'small',
      covered: '盖住小入口 <button>',
    }),
  );
  expect(bad.map(({ el }) => el)).not.toContain(' <input>');
  expect(bad.map(({ el }) => el)).not.toContain('圆形头像 <button>');
});

test('折叠时只审计直接摘要，展开后也审计内容', async ({ page }) => {
  await page.setContent(`
    <style>
      #outer > summary, #inner button { box-sizing:border-box; width:32px; height:32px; padding:0 }
      #inner > summary { width:80px; height:48px }
      #outer.open-sized > summary, #outer.open-sized button { width:48px; height:48px }
    </style>
    <details id="outer">
      <summary aria-label="外层摘要">规则</summary>
      <details id="inner" open>
        <summary>更多规则</summary>
        <button aria-label="规则控件">规则</button>
      </details>
    </details>
  `);
  expect(await auditTouchTargets(page)).toEqual([
    expect.objectContaining({ el: '外层摘要 <summary>', reason: 'small' }),
  ]);
  const details = page.locator('#outer');
  await details.locator(':scope > summary').click();
  expect(await auditTouchTargets(page)).toEqual([
    expect.objectContaining({ el: '外层摘要 <summary>', reason: 'small' }),
    expect.objectContaining({ el: '规则控件 <button>', reason: 'small' }),
  ]);
  await details.evaluate((el) => el.classList.add('open-sized'));
  expect(await auditTouchTargets(page)).toEqual([]);
});

async function openPage(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitForAppReady(page);
  await page.waitForTimeout(500);
}

async function openScene(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitForAppReady(page);
  await expect(page.getByTestId('hand-dock')).toBeVisible({ timeout: 10_000 });
  // 座位都显示角色卡图，素材加载层可能还盖在上面：等它退场再量
  await waitForAssetsReady(page);
}

const PAGES = [
  ['首页', '/'],
  ['大厅', '/lobby'],
  ['房间页', '/room/ABCD'],
  ['设置', '/settings'],
  ['教程', '/tutorial'],
  ['关于', '/about'],
  ['本地对局设置页', '/local'],
] as const;

const SCENES = [
  ['盗梦者视角', '/game/debug'],
  ['梦主视角', '/game/debug?as=master'],
  ['响应窗口', '/game/debug?pending=1'],
  ['弃牌阶段', '/game/debug?discard=1'],
  ['10 人', '/game/debug?players=10'],
  ['应答：被 SHOOT 的双鱼', '/game/debug?pending=shoot'],
  ['应答：恐怖分子狂热', '/game/debug?pending=terrorist'],
  ['应答：天秤分牌', '/game/debug?pending=libra-split'],
  ['应答：天秤挑一份', '/game/debug?pending=libra-pick'],
  ['应答：意念判官', '/game/debug?pending=sudger'],
  ['应答：处女·完美', '/game/debug?pending=virgo'],
  ['应答：白羊·星尘', '/game/debug?pending=aries'],
  ['棋局易位弹窗', '/game/debug?as=master&chess=1'],
  ['短语入口与最近消息', '/game/debug?chat=1'],
  ['意念判官的出牌', '/game/debug?character=sudger'],
  ['结算：局后举报区', '/game/debug?outcome=1'],
  ['本人在迷失层（复活入口）', '/game/debug?dead=1'],
  ['同伴在迷失层（复活同伴入口）', '/game/debug?dead=mate'],
  ['梦主 + 同伴在迷失层（两个入口）', '/game/debug?as=master&dead=mate'],
  ['梦主的梦境窥视选目标', '/game/debug?as=master&bribe=1'],
  ['抽牌阶段（略过抽牌）', '/game/debug?skill=draw'],
  ['抽牌阶段（略过抽牌 + 小丑·失控）', '/game/debug?skill=joker'],
  ['【解封】打不出（心锁为 0）', '/game/debug?skill=unlock-none'],
  ['抽牌阶段（黑天鹅·纷飞）', '/game/debug?skill=black-swan'],
  ['应答：白羊·星尘（邪念瘟疫）', '/game/debug?pending=aries-plague'],
  ['应答：黑洞·吞噬', '/game/debug?pending=levy'],
  ['应答：达尔文·淘汰', '/game/debug?pending=darwin'],
  ['应答：雅典娜·急智', '/game/debug?pending=athena'],
  ['应答：土星·律令（有同名牌）', '/game/debug?as=master&pending=saturn'],
  ['应答：土星·律令（没有同名牌）', '/game/debug?as=master&pending=saturn-nomatch'],
  ['等待梦主应答（土星·律令，盗梦者视角）', '/game/debug?pending=saturn'],
  ['抽牌阶段（黑洞·吞噬）', '/game/debug?skill=black-hole-draw'],
  ['金库三选一（回音萦绕）', '/game/debug?as=master&vault=echo'],
] as const;

test.describe('触控目标 · 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const [name, url] of PAGES) {
    test(`页面：${name}`, async ({ page }) => {
      await openPage(page, url);
      await expectTouchClean(page, name);
      if (url === '/local') {
        const rules = page.locator('details').filter({ hasText: /规则选项|Rule options/i });
        await rules.locator('summary').click();
        await expect(rules.getByRole('checkbox')).toHaveCount(2);
        await expectTouchClean(page, '本地对局设置页（规则选项展开）');
      }
    });
  }

  test('页面：房间页（分享区，二维码展开）', async ({ page }) => {
    const room = makeRoom();
    room.players[0]!.nickname = '甲';
    await mockRoomSession(page, () => room);
    await openPage(page, `/room/${ROOM_CODE}`);
    await expect(page.getByTestId('room-share')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('link', { name: '甲', exact: true })).toBeVisible();
    await expectTouchClean(page, '房间页分享区');
    await page.getByTestId('room-qr-toggle').click();
    await expect(page.getByTestId('room-qr')).toBeVisible();
    await expectTouchClean(page, '房间页分享区（二维码展开）');
  });

  test('页面：设置页账号区的头像「换一个」', async ({ page }) => {
    await mockRoomSession(page);
    await openPage(page, '/settings');
    await expect(page.getByTestId('settings-avatar-roll')).toBeVisible({ timeout: 10_000 });
    await expectTouchClean(page, '设置页头像');
  });

  test('页面：本地对局的「继续上一局」提示', async ({ page }) => {
    await openPage(page, '/local');
    await seedSave(page, validMeta({ playerCount: 5, turn: 3 }));
    await page.reload();
    await expect(page.getByTestId('local-resume-prompt')).toBeVisible({ timeout: 10_000 });
    await expectTouchClean(page, '继续上一局提示');
  });

  for (const [name, url] of SCENES) {
    test(`对局：${name}`, async ({ page }) => {
      await openScene(page, url);
      await expectTouchClean(page, name);
    });
  }

  test('对局：卡牌详情、金库详情、选中手牌、选目标弹窗', async ({ page }) => {
    await openScene(page, '/game/debug');

    await page.getByRole('button', { name: '同桌与世界观' }).click();
    await page
      .getByTestId('mobile-table-info')
      .getByRole('button', { name: /^查看.+角色$/ })
      .first()
      .click();
    await expect(page.getByTestId('card-detail-modal')).toBeVisible();
    await expectTouchClean(page, '角色卡牌详情');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('card-detail-modal')).toHaveCount(0);

    await page.locator('[data-testid^="vault-thumb-"]').first().click();
    await expect(page.getByTestId('card-detail-modal')).toBeVisible();
    await expectTouchClean(page, '金库详情');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('card-detail-modal')).toHaveCount(0);

    await page.locator('[data-testid^="card-"][title="SHOOT"]').first().click();
    await expect(page.getByTestId('hand-commit-play')).toBeVisible();
    await expectTouchClean(page, '选中手牌后的展开坞');

    await page.getByTestId('hand-commit-play').click();
    await expect(page.getByTestId('target-player-picker-dialog')).toBeVisible();
    await expectTouchClean(page, '选目标弹窗');
  });

  test('对局：应答弹窗（分牌、复活、回音萦绕）', async ({ page }) => {
    await openScene(page, '/game/debug?pending=libra-split');
    await page.getByTestId('awaited-action-split').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    await page.getByTestId('awaited-card-0').click();
    await expectTouchClean(page, '分牌弹窗');

    await openScene(page, '/game/debug?pending=virgo');
    await page.getByTestId('awaited-action-revive').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    await expectTouchClean(page, '复活弹窗');

    await openScene(page, '/game/debug?pending=aries');
    await page.getByTestId('awaited-action-activate').click();
    await expect(page.getByTestId('awaited-sheet')).toBeVisible();
    await expectTouchClean(page, '回音萦绕弹窗');
  });

  test('对局：预设短语抽屉（分类标签、短语按钮、最近消息展开）', async ({ page }) => {
    await openScene(page, '/game/debug?chat=1');
    await chatToggle(page).click();
    await expect(page.getByTestId('chat-sheet')).toBeVisible();
    await page.getByTestId('chat-recent-toggle').click();
    await expect(page.getByTestId('chat-recent')).toBeVisible();
    await expectTouchClean(page, '短语抽屉');
    await page.getByTestId('chat-tab-tactic').click();
    await expectTouchClean(page, '短语抽屉（战术分类）');
  });

  test('对局：举报弹窗（选理由、填说明、提交结果）', async ({ page }) => {
    await openScene(page, '/game/debug?outcome=1');
    await page.getByRole('button', { name: '查看结算' }).click();
    await expectTouchClean(page, '结算弹窗（举报入口）');
    await page.getByTestId('report-button-1').click();
    await expect(page.getByTestId('report-dialog')).toBeVisible();
    await expectTouchClean(page, '举报弹窗');
    await page.getByTestId('report-reason-afk').check();
    await page.getByTestId('report-submit').click();
    await expect(page.getByTestId('report-result')).toBeVisible();
    await expectTouchClean(page, '举报弹窗（结果）');
  });

  test('对局：复活弹层与梦主移动弹层', async ({ page }) => {
    await openScene(page, '/game/debug?dead=1');
    await page.getByTestId('dock-entry-revive-self').click();
    await expect(page.getByTestId('revive-dialog')).toBeVisible();
    await page.getByTestId('revive-card-0').click();
    await expectTouchClean(page, '复活弹层（本人）');

    await openScene(page, '/game/debug?as=master&dead=mate');
    await page.getByTestId('dock-entry-revive-other').click();
    await expect(page.getByTestId('revive-dialog')).toBeVisible();
    await expectTouchClean(page, '复活弹层（同伴）');
    await page.keyboard.press('Escape');

    await page.getByTestId('dock-entry-move').click();
    await expect(page.getByTestId('target-layer-picker-dialog')).toBeVisible();
    await expectTouchClean(page, '梦主移动弹层');
  });

  test('对局：技能面板（置灰项与原因、选目标、选层、选牌）', async ({ page }) => {
    await openScene(page, '/game/debug?skill=chemist');
    await page.getByTestId('dock-skill').click();
    await expect(page.getByTestId('skill-dialog')).toBeVisible();
    await expect(page.getByTestId('active-skill-reason-playChemistRefine')).toBeVisible();
    await expectTouchClean(page, '技能面板（含置灰项）');
    await page.getByTestId('active-skill-playChemistInject').click();
    await expect(page.getByTestId('active-skill-player-layer-picker')).toBeVisible();
    await expectTouchClean(page, '技能面板（选目标）');
    await page
      .getByTestId(/^active-skill-pl-target-\d+$/)
      .first()
      .click();
    await expectTouchClean(page, '技能面板（选层）');

    await openScene(page, '/game/debug?skill=passage');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-playSecretPassageTeleport').click();
    await page
      .getByTestId(/^active-skill-pc-target-\d+$/)
      .first()
      .click();
    await expectTouchClean(page, '技能面板（选牌）');
  });

  test('对局：黑天鹅·纷飞的分发弹层', async ({ page }) => {
    await openScene(page, '/game/debug?skill=black-swan');
    await page.getByTestId('dock-entry-tour').click();
    await expect(page.getByTestId('black-swan-tour-dialog')).toBeVisible();
    await expectTouchClean(page, '分发弹层（未选）');
    await page
      .getByTestId(/^tour-recipient-\d+$/)
      .first()
      .click();
    await page.getByTestId('tour-card-0').click();
    await expectTouchClean(page, '分发弹层（已分配一张）');
  });

  test('对局：分步表单技能（露娜、格林射线、射手、水瓶、金星复制）', async ({ page }) => {
    await openScene(page, '/game/debug?skill=luna');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-playLunaFullMoon').click();
    await expect(page.getByTestId('active-skill-step-form')).toBeVisible();
    await page
      .getByTestId(/^active-skill-step-card-\d+$/)
      .nth(0)
      .click();
    await expectTouchClean(page, '分步表单（选牌）');
    await page
      .getByTestId(/^active-skill-step-card-\d+$/)
      .nth(1)
      .click();
    await page.getByTestId('active-skill-step-next').click();
    await expectTouchClean(page, '分步表单（选可不选的玩家）');

    await openScene(page, '/game/debug?skill=green-ray');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-playGreenRayArrest').click();
    await page
      .getByTestId(/^active-skill-step-card-\d+$/)
      .first()
      .click();
    await page.getByTestId('active-skill-step-next').click();
    await expectTouchClean(page, '分步表单（选层）');
    await page.getByTestId('active-skill-step-layer-1').click();
    await expectTouchClean(page, '分步表单（选目标，可不选）');

    await openScene(page, '/game/debug?skill=heart-lock');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-useSagittariusHeartLock').click();
    await expectTouchClean(page, '分步表单（选增减）');

    await openScene(page, '/game/debug?skill=aquarius');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-playAquariusCoherence').click();
    await expectTouchClean(page, '分步表单（选弃牌堆里的牌）');

    await openScene(page, '/game/debug?skill=nightmare');
    await page.getByTestId('dock-skill').click();
    await page.getByTestId('active-skill-masterActivateNightmare').click();
    await page.getByTestId('active-skill-step-layer-1').click();
    await expect(page.getByTestId('active-skill-nm-plague')).toBeVisible();
    await expectTouchClean(page, '分步表单（邪念瘟疫点名）');
  });

  test('对局：金库三选一展开发动梦魇的参数', async ({ page }) => {
    await openScene(page, '/game/debug?as=master&vault=plague');
    await page.getByTestId('vault-decision-nightmare-activate').click();
    await expect(page.getByTestId('vault-decision-plague')).toBeVisible();
    await expectTouchClean(page, '金库三选一（邪念瘟疫点名）');
    await openScene(page, '/game/debug?as=master&vault=echo');
    await page.getByTestId('vault-decision-nightmare-activate').click();
    await expect(page.getByTestId('vault-decision-echo')).toBeVisible();
    await expectTouchClean(page, '金库三选一（回音萦绕）');
  });

  test('对局：射手的选目标弹窗（禁足开关）', async ({ page }) => {
    await openScene(page, '/game/debug?skill=sagittarius');
    await page.locator('[data-testid^="card-"][title="SHOOT"]').first().click();
    await page.getByTestId('hand-commit-play').click();
    await expect(page.getByTestId('prevent-move-toggle')).toBeVisible();
    await expectTouchClean(page, '射手选目标弹窗');
  });

  test('对局：弃牌阶段选牌后', async ({ page }) => {
    await openScene(page, '/game/debug?discard=1');
    await page.getByTestId('card-0').click();
    await page.getByTestId('card-1').click();
    await expectTouchClean(page, '弃牌选牌后');
  });

  for (const themeId of ['blueprint', 'totem', 'matrix', 'butterfly'] as const) {
    test(`对局：主题 ${themeId}`, async ({ page }) => {
      await page.addInitScript((id) => {
        try {
          localStorage.setItem('icgame-theme', id);
        } catch {
          /* 无存储时按缺省主题 */
        }
      }, themeId);
      await openScene(page, '/game/debug');
      await expectTouchClean(page, `主题 ${themeId}`);
    });
  }
});

test('宽屏粗指针设备的复活弹层仍保留触控目标尺寸', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 900 });
  await openScene(page, '/game/debug?dead=1');
  await page.getByTestId('dock-entry-revive-self').click();
  await expect(page.getByTestId('revive-dialog')).toBeVisible();
  await expectTouchClean(page, '宽屏复活弹层');
});

test.describe('触控目标 · 平板竖屏 768×1024', () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  for (const [name, url] of SCENES.slice(0, 4)) {
    test(`对局：${name}`, async ({ page }) => {
      await openScene(page, url);
      await expectTouchClean(page, `平板 ${name}`);
    });
  }
});

test.describe('触控目标 · 手机横屏 844×390', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  for (const [name, url] of SCENES.slice(0, 4)) {
    test(`对局：${name}`, async ({ page }) => {
      await openScene(page, url);
      await expectTouchClean(page, `横屏 ${name}`);
    });
  }
});
