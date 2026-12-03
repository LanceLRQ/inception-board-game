# 对局运行界面与交互体验三批优化计划

- 日期：2026-12-03
- 范围：`game/packages/client` 对局运行时（`MatchRuntime`、牌桌布局、梦境层卡、掷骰弹层、手牌坞、响应窗口、历史记录、音效与动效）及相关单测/E2E。
- 约束：
  - 严禁修改 `docs/ui/baseline/` 任何文件；
  - UI 图标仅使用 `lucide-react`，禁止 emoji；非测试源码禁止 `console.*`；
  - 标识符不使用 `optimize`/`fix`/`improved` 等后缀；
  - 保持所有现有 E2E 与单元测试语义兼容（或同步更新受有意设计变更影响的测试），每批完成后独立复核并单独提交。

---

## 第一批（P0）：修硬伤与闭环核心体验

- [x] **P0-1 修复桌面端手牌卡名底边裁切（L1）**
  - 位置：`game/packages/client/src/styles/tabletop.css`、`DesktopDock.tsx`
  - 目标：在 1440×900 与 1280×720 视口下，手牌卡片底部的中文/英文卡名完整显示不被 `overflow: hidden` 裁切，且选中上浮 `-12px` 时不顶切卡图上沿。
- [x] **P0-2 修复 1280×720 笔记本视口纵向溢出（L2）**
  - 位置：`game/packages/client/src/styles/tabletop.css`
  - 目标：桌面端 `tabletop-stage` 行高改为响应式（如手牌区 `clamp(224px, 31dvh, 296px)`、矮屏下压缩顶栏/梦境层高），保证 1280×720 一屏完整呈现 4 层梦境 + 牌堆条 + 动态条 + 手牌区，无意外裁剪与强制纵滚。
- [x] **P0-3 修复单层 4+ 玩家头像被隐形横向滚动截断（L3）**
  - 位置：`DreamLayerCard.tsx`、`game/packages/client/src/styles/tabletop.css`
  - 目标：同层多名玩家（4–10 人）时改用紧凑叠放或自动折行布局；超过展示上限时显式展示 `+N` 溢出徽章（含完整名单 `title`/`aria-label`），不静默隐藏同层玩家，且始终优先保证本人头像可见。
- [x] **P0-4 金库解锁自动翻面 + 翻面层号角标 + 已窥视金库快捷标识（D1 / A3 / D2）**
  - 位置：`DreamLayerCard.tsx`、`game/packages/client/src/styles/tabletop.css`
  - 目标：
    - 当某层任一金库状态从未公开变为 `opened === true` 时，自动将 `vaultIndex` 切换到该已解锁金库并触发 3D 翻面（`flipped = true`），之后仍允许玩家手动翻回查看层号；
    - 翻面状态下保留轻量层号角标（如 `L1` / `第 1 层`），底部按钮采用半透明渐变托底，避免直接糊在卡面关键文字上；
    - 对于「仅你可见」的已窥视金库，在状态按钮中直接附带语义图标与内容提示（金币 / 机密），无需反复翻面回忆。
- [x] **P0-5 重做掷骰弹层：补齐判定规则与结算结论，非本人掷骰轻量化（感知 #1）**
  - 位置：`DiceGatePanel.tsx`、`game/packages/client/src/components/MatchRuntime/model/diceGate.ts`、`tabletop.css`、i18n
  - 目标：
    - 掷骰前展示简明判定规则说明（如 SHOOT 命中/闪避或拼点规则、地狱按点数抽牌规则等）；
    - 掷骰落定后除原始点数外，展示清晰的结算结论摘要（如谁胜谁负、命中/未命中、抽牌/移层等）；
    - 当当前玩家未参与本次掷骰（非 roller）时，改用不遮黑全屏的轻量悬浮面板，避免频繁打断观局与思考。

---

## 第二批（P1）：空间重构与局势感知跃升

- [x] **P1-1 盘活右侧 284px 面板：上下文角色信息 + 实时战报流（L4 / 感知 #2 #3）**
  - 位置：`DesktopStage.tsx`、`MatchHistoryPanel.tsx`（共享事件订阅/格式化）、`tabletop.css`
  - 目标：
    - 桌面端未选牌时，右侧栏上部展示「我的身份（阵营、角色名、技能摘要与点击查看全卡）」，下部展示紧凑「实时战报流」（最近 6–8 条关键出牌、目标、移层、掷骰与金库事件）；
    - 选中或悬停手牌时切换展示卡牌详情，不再出现 80% 空白黑板。
- [x] **P1-2 恢复弃牌堆顶展示，固定左侧座位顺序并增加「我」标签（感知 #2 #3）**
  - 位置：`tabletop.css`、`DesktopStage.tsx`、`PileRow.tsx`
  - 目标：
    - 取消 `tabletop.css` 对弃牌堆顶卡图与卡名的 `display: none` 隐藏，让玩家一眼可见最新弃牌；
    - 左侧同桌玩家列表改为固定座次顺序（不再每回合上下跳动重排），使用醒目的当前行动指示条/高光定位行动者，并为本人座位添加清晰「我」徽章。
- [x] **P1-3 优化移动端（390×844）布局与空间分配（L5）**
  - 位置：`MobileLayout.tsx`、`MobileDock.tsx`、`MobileTopBar.tsx`、`tabletop.css`
  - 目标：
    - 将「游戏教程说明书」从手牌区标题栏移至顶栏图标按钮或「同桌与世界观」面板，避免挤占手牌操作行；
    - 压缩移动端梦境层条高度，让 4 层梦境 + 牌堆条/动态条在 390×844 下无需大幅滚屏即可一眼把握全局。
- [x] **P1-4 心锁语义标识与「所在层」柔化视觉引导（A2 / 感知 #4）**
  - 位置：`DreamLayerCard.tsx`、`tabletop.css`
  - 目标：
    - 将所在层纯白硬描边（`#f5f8fa`）替换为暖金辉光描边 + 轻量「你在本层」角标；
    - 为心锁骰子补充语义标签/tooltip（`心锁 N`），心锁归零时给出清晰的「已破锁」视觉态。

---

## 第三批（P2）：交互提速与视听质感打磨

- [x] **P2-1 出牌与响应交互提速（双击快打、键盘快捷键、无解封牌轻量提示）**
  - 位置：`DesktopDock.tsx`、`DockHandCard.tsx`、`ResponseWindow.tsx`、`DockOps.tsx`
  - 目标：
    - 支持桌面端双击可打手牌直接触发打出，支持基础快捷键（`1-9` 选牌、`Enter` 打出、`Esc` 取消选牌），且在弹窗或输入框聚焦时自动让出；
    - 解封响应窗口里标注当前层心锁变化提示（如心锁 1→0 将直接开启金库）；当玩家无可用解封牌时减少强阻断感；
    - 有可用抽牌技能时给技能按钮增加明显高亮提示，防止新手误点直接抽牌。
- [x] **P2-2 补齐对局关键事件音效与动效节拍联动（D3 / D4）**
  - 位置：`game/packages/client/src/lib/audio.ts`（或 Web Audio 合成轻音效）、`useSoundEffect.ts`、`MatchFx.tsx`、`DreamLayerCard.tsx`
  - 目标：
    - 在现有 4 个音频基础上，使用轻量无外部大文件依赖的 Web Audio 合成（或内置轻音效）补齐：轮到自己、抽牌/出牌、心锁下降、金库解锁、响应提示、击杀等关键事件反馈，并完全遵循现有音量与静音开关；
    - 增强心锁数值变化与金库自动翻面的视觉联动反馈（并尊重 `prefers-reduced-motion`）。
- [x] **P2-3 历史记录按回合分组去噪与残余硬编码文案 i18n 化（D6）**
  - 位置：`MatchHistoryPanel.tsx`、`historyEntries.ts`、`DiceGatePanel.tsx`、`DesktopDock.tsx`、i18n JSON
  - 目标：
    - 历史记录按「回合 N」分组折叠或加清晰分隔头，合并/降噪冗余阶段切换步号，修复中英文拼接空格（如 `Player 1 抽取 2 张牌`）；
    - 清理 `DiceGatePanel.tsx`、`DesktopDock.tsx` 等处残余硬编码中文至 i18n 资源。
