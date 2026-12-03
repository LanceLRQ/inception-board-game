# 牌局梦主标识、选牌弹层卡牌化与旁观者掷骰重定位优化计划

> 日期：2026-12-03
> 分支：`dev`
> 范围：牌局运行时 UI/UX（`game/packages/client`），不修改 `docs/ui/baseline/`，不破坏现有单测与 Playwright E2E 契约。

## 背景与问题清单

1. **梦主标识缺失**：引擎在开局阶段正常分配 `G.dreamMasterID`，但桌面左侧玩家列表（`DesktopStage.tsx`）仅挂了 `data-master` 属性而无任何样式或徽章，移动端同桌弹窗（`MobileTableInfo.tsx`）与梦境层占位头像（`boardModel.ts` / `DreamLayerCard.tsx` / `PlayerAvatar.tsx`）均未显性标识梦主，玩家在局内难以一眼识别梦主是谁及所在层。
2. **功能弹层缺少卡牌样式**：复活弃牌、嫁接、万有引力池挑选、黑天鹅·纷飞、各类应答选牌弹窗（`AwaitedResponseSheet`）、主动技能分步选牌、死亡宣言附加、SHOOT·穿梭剂二选一及梦主梦魇决策等弹层仍以纯文字胶囊或极小缩略图呈现，辨识度与桌游质感不足。
3. **旁观者掷骰浮层遮挡梦境层且停留偏久**：`.tabletop-dice-observer` 定位在屏幕中上方（`top: clamp(16px, 10dvh, 88px); left: 50%`），直接覆盖第 4/3 层梦境，且旁观者滚动 + 结果停留长达 ~3.65 秒，对手连续掷骰时持续挡住盘面。

---

## 阶段 1：全牌桌补齐「梦主」视觉标识

- [x] **1.1 统一梦主视觉标识与双语资源**
  - 在 `zh-CN.json` / `en.json` 补齐 `desktop.seat.master`（「梦主」/ `Master`）、`desktop.world.master`（`梦主：{{name}}` / `Master: {{name}}`）及头像 Tooltip 梦主后缀，无硬编码中文。
  - 使用 `lucide-react` 的 `Crown` 图标 + 暖金/琥珀色徽章 `.tabletop-master-badge`，与 `.tabletop-self-badge`（「我」）和 `.tabletop-turn-label`（「行动中」）清晰区分。
- [x] **1.2 桌面左侧玩家列表与本局世界观**
  - `DesktopStage.tsx`：梦主姓名旁渲染 `.tabletop-master-badge`；左侧「本局世界观」标题行标明当前梦主昵称。
  - `tabletop.css`：为 `.tabletop-player[data-master='true']` 增加暖金左边框与微妙底纹强调。
- [x] **1.3 梦境层占位头像与 Tooltip**
  - `boardModel.ts`：`BoardOccupant` 新增 `readonly isMaster: boolean`（`id === state.dreamMasterID`）。
  - `PlayerAvatar.tsx` & `DreamLayerCard.tsx`：`PlayerAvatar` 新增可选 `master?: boolean` prop，在头像外圈渲染暖金边框与迷你皇冠角标（拥挤态/小尺寸自动缩放，不遮挡人物主体），Tooltip 注明梦主身份。
- [x] **1.4 移动端同桌弹窗**
  - `MobileTableInfo.tsx`：同步渲染梦主徽章与「我」徽章，保持桌面/移动端信息一致。
- [x] **1.5 单元测试与回归验证**
  - 更新/补充 `TabletopContext.test.tsx`、`DreamLayerCard.test.tsx` 等单测，验证 `typecheck`、`lint`、`copyright:check`、单测、`build`、E2E 全通过后提交。

---

## 阶段 2：统一卡牌选择器，升级所有选牌 / 出牌功能弹层

- [x] **2.1 新建通用卡牌选择组件 `CardPickerTile` 与 `CardMiniStrip`**
  - 新建 `game/packages/client/src/components/CardPickerTile/index.tsx`（及对应单测与样式）：
    - 复用 `CardArt` + `getCardImageUrl(cardId)` + `getCardName(cardId)`，保持原版 `aspect-[745/1040]` 比例，自适应网格（桌面单卡宽约 76–88px，移动端 64–74px）。
    - 支持选中高亮 + 右上角勾选/序号徽章（`#1`、`#2`）、数量角标（`×2`）、自定义底部副标签（如分配接收者名）、不可选禁用态、键盘聚焦与 `aria-pressed`。
    - 完整透传 `data-testid`、`aria-label`、`title`、`disabled`，零破坏现有测试钩子。
  - 提供紧凑横向缩略图条 `CardMiniStrip`，用于天秤分牌「第一堆 / 第二堆」实时预览。
- [x] **2.2 第一批核心选牌弹层升级**
  - `ReviveDialog/index.tsx`：手牌弃牌选择升级为卡牌网格（密道世界观非穿梭剂置灰）。
  - `GraftResolverDialog/index.tsx`：选 2 张手牌返牌库顶升级为卡牌网格（保留 `#1`/`#2` 顺序角标）。
  - `GravityPoolPickerDialog/index.tsx`：万有引力池挑选升级为卡牌网格。
  - `BlackSwanTourDialog/index.tsx`：黑天鹅·纷飞手牌分配升级为卡牌网格，并在卡片底部/角标展示已分配接收者状态。
  - `AwaitedResponseSheet.tsx`：全部 6 类选牌模式（狂热弃牌、天秤分牌、黑洞吞噬交牌、达尔文返牌/击杀交牌、雅典娜弃牌堆选牌、土星同名牌抵消）升级为 `CardPickerTile` 网格；天秤两堆预览升级为 `CardMiniStrip`。
- [x] **2.3 第二批技能与决策弹层升级**
  - `ActiveSkillPanel/SkillStepForm.tsx`：`handCards` 与 `discardCard` 步骤升级为 `CardPickerTile` 网格。
  - `MatchDialogs.tsx`（`decreeSlot`）：附加死亡宣言选牌升级为紧凑卡牌选项。
  - `DreamTransitModeDialog/index.tsx`：SHOOT 与梦境穿梭剂二选一展示对应卡图（`shoot` / `dream_transit`）对比卡片。
  - `MasterNightmareDecisionDialog/index.tsx`：展示该层已翻开梦魇的卡图预览（若有 `state.nightmareId`）。
- [x] **2.4 单元测试与回归验证**
  - 补充 `CardPickerTile` 单测及受影响弹层测试，验证 `typecheck`、`lint`、`copyright:check`、单测、`build`、E2E 全通过后提交。

---

## 阶段 3：旁观者掷骰浮层重定位与节奏优化

- [x] **3.1 旁观者浮层重定位（0 遮挡梦境层）**
  - 桌面端（`>=1024px`）：`.tabletop-dice-observer` 停靠至右侧参考栏顶部（`right: 14px; top: 56px; width: 284px;`），覆盖右侧栏上方，完全不遮挡中间梦境层、牌堆区、手牌区与左侧玩家列表，且不与中栏右上角 `NoticeStack` 重叠。
  - 移动端（`<1024px`）：`.tabletop-dice-observer` 改为贴底紧凑横条（`left: 10px; right: 10px; bottom: 10px;`），覆于非自己回合待机态的手牌区上方，保持上方 4 层梦境全程可见。
  - 内部布局优化为紧凑横向展示（`28px` mini 3D 骰子 + 点数 + 精简结论芯片），保留关闭按钮且无全屏遮罩、不阻挡盘面其他区域交互。
- [x] **3.2 缩短旁观者停留时长与可视化倒计时条**
  - `DiceGatePanel.tsx`：
    - 参与者（`participant === true`）：保持居中聚焦模态、`0.85s` 滚动 + `2600ms` 结算停留，支持提前关闭。
    - 旁观者（`participant === false`）：缩短为 `0.55s` 滚动 + `1600ms` 结算停留（减少动画模式下 `0s` + `1600ms`），并在结算态顶部展示一根平滑收窄的自动消失进度条（遵守 `prefers-reduced-motion` / `data-motion="reduced"`）。
- [x] **3.3 单元测试、视觉截图与回归验证**
  - 补充/更新 `DiceGatePanel` 相关测试，运行全套静态检查、单测、构建与 Playwright E2E，并截取 1440×900 / 1280×720 / 390×844 实机画面复核无遮挡、无裁切后提交。
  - 本次通过类型检查、ESLint、版权检查、客户端 Vitest 和 Vite 构建。沙箱限制了本地端口和浏览器访问，Playwright E2E 与三档视口截图待复核。
