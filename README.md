# 盗梦都市 · Inception City Online

> 移动端优先的桌游《盗梦都市》在线复刻版
> Mobile-first online adaptation of the board game *Inception City*

这是由爱好者制作的非商业桌游 PWA，支持 4–10 人游玩。你可以在本机和 Bot 对局、用房间码邀请好友，也可以在大厅加入公共房间或排队快速匹配。项目支持私有部署，建议 18 岁及以上玩家游玩。

> 📜 本项目代码采用 MIT 协议开源；游戏素材版权归原桌游发行商所有，仅限爱好者非商业使用。完整条款见文末 [版权声明](#️-版权声明与使用说明--copyright--fair-use-notice) 与 [NOTICE](./NOTICE) 文件。

---

## 项目特性 · Features

- 38 名盗梦者、15 名梦主、6 张梦魇牌与 20 种行动牌。好友房和本地对局可分别启用 EX 行动牌「移形换影」与扩展包角色，两项默认关闭。
- 移动端优先的 PWA，支持离线访问。手机和桌面共用暗色牌桌，手机顶栏下可查看身份与世界观。
- 纯本地人机对局在浏览器中运行，进度自动保存到本机，刷新后可以续玩。
- 好友房使用 6 位房间码或邀请链接，空位可补 Bot。大厅提供公共房间列表和快速匹配，联机由服务端判定。
- 匿名身份使用 12 位恢复码跨设备找回，在新设备恢复后旧令牌失效。用于反作弊的设备指纹须经本人同意才启用，可在设置页撤回。
- 个人资料展示战绩，本人可查对局记录并打开回放播放器。联机结算评选最佳玩家（MVP），已解锁的成就可在设置页查看。
- TypeScript 全栈，前端使用 React 与 Vite，后端使用 Koa、Socket.IO 和自建对局运行器。

## 游戏说明 · Game Manual

原版桌游规则说明存放于 [`docs/manual/`](./docs/manual/) 目录，包含：

- 游戏总览与组件清单
- 开局布置与流程说明
- 行动牌 / 盗梦者 / 梦主 / 梦魇能力详述
- 附录与致谢

38 名盗梦者与 15 名梦主的技能已全部实装（53/53，100%）。

## 私有部署 · Self-Hosting

本项目**明确支持个人/社区私有部署**，不锁定任何云厂商。

### 最小部署需求

| 组件 | 最低配置 | 推荐 |
|------|---------|------|
| CPU | 1 vCPU | 2 vCPU |
| 内存 | 512 MB | 1 GB |
| 磁盘 | 2 GB | 10 GB |
| Docker | 24+（含 Compose v2） | - |

PostgreSQL 16 与 Redis 7 由 Compose 一并启动，不需要另行安装。

### Docker Compose 部署（推荐）

```bash
git clone https://github.com/<owner>/inception-board-game.git
cd inception-board-game/game
./scripts/prod.sh init     # 复制 .env 并生成 JWT_SECRET、POSTGRES_PASSWORD、REDIS_PASSWORD
./scripts/prod.sh build    # 构建后端与前端镜像（首次约需十分钟）
./scripts/prod.sh start    # 启动 Postgres、Redis、后端与前端
./scripts/prod.sh health   # 逐项探活
# 默认 http://localhost/ （前端端口 80，可用 CLIENT_PORT 修改）
```

### 关键环境变量

```bash
JWT_SECRET=<随机 32 字节以上>            # 必填，留空时由 prod.sh init 生成
POSTGRES_PASSWORD=<强密码>               # 必填，留空时由 prod.sh init 生成
REDIS_PASSWORD=<强密码，只用字母和数字>   # 必填，留空时由 prod.sh init 生成
WS_CORS_ORIGIN=                          # 留空即只允许同源（自带 nginx 是同源部署）；前后端分域名时填前端页面的源
CLIENT_PORT=80                           # 前端对外端口
```

完整的变量说明、排障与安全清单见 [`docs/ops/docker-deploy.md`](./docs/ops/docker-deploy.md)。

### 自托管不等于商业部署

即便你私有部署，依然受本项目版权条款约束：**禁止任何商业化使用**（付费、广告、订阅等）。

## 贡献 · Contributing

欢迎 Issue 与 PR！在提交代码前请阅读本文末版权声明及 [NOTICE](./NOTICE) 文件。

## 许可 · License

本项目采用**代码与素材分离的双重许可**：

| 部分 | 协议 | 说明 |
|------|------|------|
| 源代码 | [MIT License](./LICENSE) | 可自由使用、修改、商用（仅代码本身） |
| 游戏素材 | All Rights Reserved | 版权归原桌游《盗梦都市》发行商——**广州千骐动漫有限公司**，仅限爱好者非商业使用 |

This project uses a **dual licensing structure** separating code from game assets:

| Component | License | Notes |
|-----------|---------|-------|
| Source code | [MIT License](./LICENSE) | Free to use, modify, distribute — including commercially (code only) |
| Game assets | All Rights Reserved | Copyright of Guangzhou Qianqi Animation Co., Ltd. (publisher of *Inception City*). Fan-use only, non-commercial. |

---

## ⚠️ 版权声明与使用说明 · Copyright & Fair Use Notice

> 📄 本项目采用**代码与素材分离的双重许可结构**，完整法律声明见 [NOTICE](./NOTICE) 文件。

### 中文

本项目是**由爱好者发起的非商业化在线复刻**，仅供学习、交流与游戏玩法探讨使用。

#### 📦 代码部分 · Code

- **源代码**：采用 [MIT License](./LICENSE) 开源
- 代码部分本身（如房间系统、匿名身份、网络层实现、UI 组件等**不依赖原桌游素材的纯技术实现**）可被任何人自由使用、修改、商用
- 但注意：**整体发布运营本项目即视为使用了原桌游素材**，仍需遵守下方素材条款

#### 🎨 游戏素材部分 · Game Assets

**卡牌美术、卡牌文案、游戏规则、命名体系、世界观设计**：

- 版权归原桌游《盗梦都市》发行商——**广州千骐动漫有限公司**所有
- 本项目对上述素材的使用仅属于"爱好者作品 / Fan Project"范畴
- **严禁任何形式的商业化使用**（付费、广告、订阅、虚拟道具销售、捐赠变现等）
- 严禁在未经版权方书面许可的情况下将本项目（含素材）重新打包、分发、二次出版
- 如版权方认为本项目存在侵权或使用不当，请通过 Issue 联系我们，我们会第一时间配合处理（包括但不限于修改命名、替换美术素材、下架项目）

#### 💡 为什么代码用 MIT 但整体仍禁止商业化？

因为代码和素材是**两种不同的版权客体**：

- 代码选择 MIT 是为了最大化开源友好，方便开发者学习服务端权威对局 / 匿名身份 / PWA 等技术实现
- 真正阻止商业化的是**原桌游素材版权**——任何人想商用本项目完整形态，都必须先获得原桌游发行商（广州千骐动漫有限公司）的商业授权（本项目不提供这种授权）
- 如果你想基于本项目代码做**完全自研素材**的衍生作品（自己的卡牌/美术/规则），那代码 MIT 允许你这么做

#### 🚫 其他约束

- **本项目与原桌游发行商无任何商业关联与官方背书**
- 游玩或部署本项目 = **同意**上述全部条款

### English

This project is a **non-commercial fan-made online adaptation** of the board game *Inception City*, intended solely for learning, discussion, and gameplay exploration.

#### 📦 Code

- **Source code** is released under the [MIT License](./LICENSE).
- Purely technical components (room system, anonymous identity, networking, UI components — anything **not tied to the original board game's assets**) may be freely used, modified, and even used commercially.
- However: **publishing or operating this project as a whole means you are also using the original game's assets**, which are subject to the terms below.

#### 🎨 Game Assets

All **card artwork, card text, game rules, naming conventions, and worldview designs** remain the intellectual property of the original publisher — **Guangzhou Qianqi Animation Co., Ltd.** (广州千骐动漫有限公司).

- This project's use falls under fan-project fair use.
- **Any form of commercial use is strictly prohibited** (paid access, ads, subscriptions, in-game purchases, donation-for-access, etc.)
- Redistribution or repackaging of the project (including assets) without the publisher's written consent is prohibited.
- If the original publisher considers this project to be infringing or inappropriate, please contact us via GitHub Issues. We will cooperate immediately (including renaming, replacing art assets, or taking the project down).

#### 💡 Why MIT code but no commercial use overall?

Code and game assets are **two distinct copyright subjects**:

- MIT on the code maximizes open-source friendliness — developers can learn from the server-authoritative match, anonymous-identity, or PWA implementation.
- The real barrier to commercialization is the **original board game's asset copyright** — anyone wanting to monetize the complete project must first obtain commercial licensing from the original publisher (Guangzhou Qianqi Animation Co., Ltd.); this project does not grant such rights.
- You are welcome to build derivative works with **fully original assets** (your own cards, art, rules) on top of this codebase — MIT permits this.

#### 🚫 Other Constraints

- **No commercial affiliation with or endorsement from the original publisher.**
- **By playing or deploying this project, you agree to all terms above.**
