// 游戏初始化 - Setup 阶段

import type { Layer, CardID, Faction } from '@icgame/shared';
import { ACTION_CARDS } from '@icgame/shared';
import { CURRENT_SCHEMA_VERSION } from './migrations.js';
import type {
  LastDiceRoll,
  PendingDiceRoll,
  ShootChoiceResume,
  ShootDiceResume,
} from './moves/diceGate.js';
import { seededShuffle } from './prng.js';
import {
  PLAYER_COUNT_CONFIGS,
  VAULT_SECRET_COUNT,
  VAULT_COIN_COUNT,
  LAYER_COUNT,
} from './config.js';

/** 开局各处洗牌用的流标签：同一种子下，不同标签得到互相独立的流 */
const SHUFFLE_LABEL = {
  deck: 'deck',
  bribe: 'bribe',
  nightmare: 'nightmare',
  vault: 'vault',
} as const;

/**
 * 构建行动牌牌库
 * 对照：docs/manual/04-action-cards.md
 * 按每张牌 quantity 字段展开，未启用扩展时跳过扩展牌
 */
/**
 * 构建初始贿赂池
 * 对照：docs/manual/03-game-flow.md 贿赂&背叛者；docs/manual/02-game-setup.md 人数配置表（贿赂牌数成功 / 失败）
 * 成功 / 失败张数按人数配置；先按种子洗乱，再按下标给不透明标识 `bribe-N`，
 * 这样标识和池内顺序都推不出成败，成败只记在 kind 字段里（由视图过滤掉）
 */
function buildInitialBribePool(
  rngSeed: string,
  dealCount: number,
  shatterCount: number,
): BribeSetup[] {
  const kinds: BribeSetup['kind'][] = [
    ...Array<BribeSetup['kind']>(dealCount).fill('deal'),
    ...Array<BribeSetup['kind']>(shatterCount).fill('fail'),
  ];
  return seededShuffle(kinds, rngSeed, SHUFFLE_LABEL.bribe).map((kind, i) => ({
    id: `bribe-${i}`,
    kind,
    status: 'inPool' as const,
    heldBy: null,
    originalOwnerId: null,
  }));
}

function buildInitialDeck(
  expansionEnabled: boolean,
  exCardsEnabled: boolean,
  rngSeed: string,
): CardID[] {
  const cards: CardID[] = [];
  for (const def of ACTION_CARDS) {
    if (def.id === 'action_shift' && !exCardsEnabled) continue;
    if (def.isExpansion && !expansionEnabled) continue;
    const qty = Math.max(1, def.quantity ?? 1);
    for (let i = 0; i < qty; i++) cards.push(def.id as CardID);
  }
  return seededShuffle(cards, rngSeed, SHUFFLE_LABEL.deck);
}

/** 金币金库打开后梦主的三个选项：派贿赂并弃梦魇 / 翻开并发动梦魇 / 弃梦魇 */
export type VaultDecisionChoice = 'bribe' | 'nightmare' | 'discard';

/**
 * 改写了 SHOOT 结算的技能来源：
 *   - 'sudger_verdict'：意念判官·定罪，目标改掷 2 颗骰、由射手挑 1 颗
 *   - 'haley_impact'：哈雷·冲击，没有实体牌，掷骰结果 -2
 *   - 'fortress_coldness'：要塞·冷酷，没有实体牌，按普通 SHOOT 的骰面结算
 */
export type ShootSkillSource = 'sudger_verdict' | 'haley_impact' | 'fortress_coldness';

/** 「视为使用 SHOOT」、没有实体牌的技能来源：这类 SHOOT 的牌 id 恒为 null，其余来源都要出一张牌 */
export const CARDLESS_SHOOT_SKILLS: readonly ShootSkillSource[] = [
  'haley_impact',
  'fortress_coldness',
];

/** 这次 SHOOT 是否没有实体牌（技能来源决定，缺省的普通出牌总有一张牌） */
export function isCardlessShootSkill(skill: ShootSkillSource | undefined): boolean {
  return skill !== undefined && CARDLESS_SHOOT_SKILLS.includes(skill);
}

export interface SetupState {
  matchId: string;
  schemaVersion: number;
  rngSeed: string;
  phase: 'setup' | 'playing' | 'endgame';
  turnPhase: 'turnStart' | 'draw' | 'action' | 'discard' | 'turnEnd';
  turnNumber: number;
  players: Record<string, PlayerSetup>;
  playerOrder: string[];
  currentPlayerID: string;
  dreamMasterID: string;
  ruleVariant: string;
  exCardsEnabled: boolean;
  expansionEnabled: boolean;
  layers: Record<number, LayerSetup>;
  vaults: VaultSetup[];
  /** 每个座位上次窥视该层时看到的内容，易位不改变这份记忆。 */
  peekedVaultsByPlayer: Record<string, Partial<Record<number, VaultSetup['contentType']>>>;
  bribePool: BribeSetup[];
  deck: DeckSetup;
  unlockThisTurn: number;
  maxUnlockPerTurn: number;
  usedNightmareIds: CardID[];
  moveCounter: number;
  activeWorldViews: CardID[];
  pendingUnlock: {
    playerID: string;
    layer: number;
    cardId: CardID;
  } | null;
  // 嫁接两阶段：playGraft 后记录，resolveGraft 消费
  // 对照：docs/manual/04-action-cards.md 嫁接（抽 3 返 2）
  pendingGraft: {
    playerID: string;
  } | null;
  // 共鸣：本回合 bonder 持有 target 的手牌，弃牌阶段前归还己手牌
  // 对照：docs/manual/04-action-cards.md 共鸣
  pendingResonance: {
    bonderPlayerID: string;
    targetPlayerID: string;
  } | null;
  // 万有引力：多目标手牌池 + 轮流挑选
  // 对照：docs/manual/04-action-cards.md 万有引力
  pendingGravity: {
    bonderPlayerID: string;
    targetIds: string[];
    pool: CardID[];
    pickOrder: string[]; // 从 bonder 起按 playOrder 顺序
    pickCursor: number;
  } | null;
  pendingNightmareUnlock?: { playerID: string; layer: number; nightmareId: CardID } | null;
  pendingNightmareParams?: { layer: number; nightmareId: CardID; activatorID: string } | null;
  // docs/manual/06-dream-master.md 棋局。fromUnlock 只用于续接解封成功后的技能。
  pendingChessTranspose?: {
    layer: number;
    openerID: string;
    fromUnlock: boolean;
    /** 日冕发动时点名阿波罗，缺省仍由梦主应答。 */
    chooserID?: string;
  } | null;
  // 移形换影（EX）：当回合开始时快照；回合末强制还原
  // 对照：docs/manual/04-action-cards.md 移形换影
  shiftSnapshot: Record<string, CardID> | null;
  // 响应窗口（能力系统）
  pendingResponseWindow: import('./engine/abilities/response-chain.js').ResponseWindowState | null;
  // 梦境窥视 · 梦主决策等待态
  //   规则：盗梦者使用【梦境窥视】效果①时，梦主先决定是否给 1 张贿赂牌 → 然后盗梦者查看金库
  //   对照：docs/manual/04-action-cards.md 梦境窥视 效果①
  //   生命周期：playPeek 挂起（若贿赂池有可派牌） → masterPeekBribeDecision 清空
  //   若贿赂池已派完 → playPeek 跳过该步，直接设置 peekReveal
  pendingPeekDecision: {
    peekerID: string;
    targetLayer: number;
  } | null;
  // 金币金库打开 · 梦主三选一等待态
  //   规则：盗梦者（含背叛者）打开放有金币的金库时，梦主在这三项里选一项：
  //     派发 1 张贿赂牌并弃掉该层梦魇 / 翻开并发动该层梦魇 / 弃掉该层梦魇、不派贿赂牌
  //   对照：docs/manual/03-game-flow.md 金库（33-36 行）、梦魇牌（94-103 行）
  //   生命周期：解封结算或技能把心锁减到 0 翻开金币金库时挂起 → masterVaultDecision 清空
  pendingVaultDecision: {
    layer: number;
    openerID: string;
  } | null;
  // 梦境窥视 · 私密展示态（对局视图按授权分支消费）
  //   revealKind='vault'：效果①（盗梦者使用），仅对 peekerID 视角透传 vaultLayer 对应的 vault 内容
  //   revealKind='bribe'：效果②（梦主使用），仅对 peekerID(=梦主) 视角透传
  //                     targetThiefID 持有的贿赂牌内容（为未来梦主隐私收紧预留授权入口）
  //   生命周期：playPeek / masterPeekBribeDecision / playPeekMaster 挂起 → peekerAcknowledge 清空
  //   对照：docs/manual/04-action-cards.md 梦境窥视 效果①/效果②
  peekReveal:
    | { peekerID: string; revealKind: 'vault'; vaultLayer: number }
    | { peekerID: string; revealKind: 'bribe'; targetThiefID: string }
    | null;
  // 天秤·平衡：bonder 把所有手牌交给 target；target 分两份；bonder 选 1 份取走
  // 对照：docs/manual/05-dream-thieves.md 天秤
  pendingLibra: {
    bonderPlayerID: string;
    targetPlayerID: string;
    /** target 提交的分组（提交后填入） */
    split: { pile1: CardID[]; pile2: CardID[] } | null;
  } | null;
  // docs/manual/03-game-flow.md 死亡：须选牌时只记录交牌双方和张数。
  pendingKillHandover?: { victimID: string; killerID: string; count: number } | null;
  // docs/manual/05-dream-thieves.md 天蝎、灵雕师、金牛：续接参数只留在引擎。
  pendingShootSkillChoice?:
    | ({
        shooterID: string;
        targetPlayerID: string;
      } & (
        | { kind: 'scorpius'; roll: null; resume: ShootChoiceResume }
        | { kind: 'soulSculptor' | 'taurus'; roll: number; resume: ShootDiceResume }
      ))
    | null;
  // 意念判官·定罪：SHOOT 双骰待选（两步 move 中间态）
  // 对照：docs/manual/05-dream-thieves.md 意念判官
  pendingSudgerRolls?: {
    rollA: number;
    rollB: number;
    targetPlayerID: string;
    cardId: CardID;
    deathFaces: number[];
    moveFaces: number[];
    extraOnMove: 'discard_unlocks' | 'discard_shoots' | null;
  } | null;
  // SHOOT 结算判定 move 时，由发动方选择目标去哪一相邻层的响应窗口。
  //   对照：docs/manual/04-action-cards.md SHOOT 解析 "由你来选择移动"
  //   生命周期：applyShootVariant 在 result==='move' 且 choices.length>=2 时挂起 →
  //             resolveShootMove(layer) 消费。choices.length===1（L1/L4）自动移动，不挂起。
  //   choices：目标当前层的相邻层列表（1..4，已排除 0 迷失层；L1→[2]、L4→[3]、L2→[1,3]、L3→[2,4]）。
  //   命中「移动」的点数不会是 6，处女·完美不会因本次结算触发。
  pendingShootMove?: {
    shooterID: string;
    targetPlayerID: string;
    /** 结算这次 SHOOT 的牌；null 表示没有实体牌（哈雷·冲击把技能视为一张 SHOOT） */
    cardId: CardID | null;
    extraOnMove: 'discard_unlocks' | 'discard_shoots' | null;
    choices: number[];
  } | null;
  // 筑梦师·迷宫：被困玩家在其下回合结束前不受行动牌+技能影响、不能移动
  // 对照：docs/manual/05-dream-thieves.md 筑梦师
  mazeState: {
    mazedPlayerID: string;
    /** 解除时机：被困者的"下个回合 turnNumber"，到达 turnEnd 后清除 */
    untilTurnNumber: number;
  } | null;
  /**
   * 白羊·星尘：盗梦者被击杀时，若白羊存活且被击杀者所在层有未翻梦魇，
   * 则挂起白羊的"发动 or 弃"选择；在 playAriesStardustActivate/Discard 或 turn.onEnd 清空。
   * 对照：docs/manual/05-dream-thieves.md 白羊 62-71 行
   * 说明：本批次为简化 pending（非完整响应窗口栈），可被框架替换。
   */
  pendingAriesChoice: {
    ariesID: string;
    victimLayer: number;
    victimID: string;
  } | null;
  /**
   * 处女·完美：任意玩家骰出 6 时挂起处女的"三选一"决策窗口
   *   3 个选项：复活己方死者 / 抽 2 张 / 传送任一层
   * 对照：docs/manual/05-dream-thieves.md 处女
   * 生命周期：settleVirgoPerfect 检测到处女且该次 SHOOT 的最终结算点数=6 时挂起；
   *           respondVirgoPerfect(choice, params) 消费并清空。
   * 与 pendingShootMove 关系：pendingShootMove 优先（先选层），关闭后的结算再触发本窗。
   */
  pendingVirgoChoice: {
    virgoID: string;
    triggerRoll: number;
    shooterID: string;
  } | null;
  /**
   * SHOOT 响应窗口（pre-roll）：当 SHOOT 发动且目标可响应时挂起，等待目标决策。
   * 当前消费方：双鱼·闪避。后续可扩展 恐怖分子·讹诈 等。
   * 对照：docs/manual/05-dream-thieves.md 双鱼
   * 生命周期：
   *   - applyShootVariant 在随机 D6 之前检查
   *   - target 是双鱼且 canPiscesEvade → 挂起本窗口 + 提前 return（未弃 SHOOT 卡）
   *   - respondShootEvade：target 闪避（applyPiscesEvade + 弃 SHOOT 卡）
   *   - respondShootPass：target 放弃响应 → 重入 SHOOT 核心继续 D6 流程
   */
  pendingShootResponse: {
    shooterID: string;
    targetPlayerID: string;
    /** 被应答的 SHOOT 用的牌；null 表示没有实体牌（哈雷·冲击、要塞·冷酷），此时 skill 必为 CARDLESS_SHOOT_SKILLS 之一 */
    cardId: CardID | null;
    sameLayerRequired: boolean;
    deathFaces: number[];
    moveFaces: number[];
    extraOnMove: 'discard_unlocks' | 'discard_shoots' | null;
    decreeId?: CardID;
    preventMove?: boolean;
    /**
     * 响应类型：
     *   - 'pisces'：双鱼·闪避（默认值，向后兼容；可省略）
     *   - 'terrorist'：恐怖分子·狂热（target 必须弃 1 张否则骰 -1）
     */
    responseType?: 'pisces' | 'terrorist';
    /**
     * 这次 SHOOT 由哪个技能改写了结算：应答结束后重入结算时据此还原。
     * 取值见 ShootSkillSource；缺省为普通出牌。
     */
    skill?: ShootSkillSource;
  } | null;
  /**
   * 黑洞·吞噬：黑洞放弃抽牌后，同层有手牌的每个其他玩家各自选 1 张交给黑洞。
   * waiting 是还没交牌的人（按座次排列），同时发起、不限先后；每人交出牌时牌立即转到黑洞手里并移出名单，
   * 名单清空时清空本字段并结束抽牌阶段。交出的是哪张只有交牌人与黑洞知道，所以状态里不存牌。
   * 对照：docs/manual/05-dream-thieves.md:150-158 黑洞
   */
  pendingBlackHoleLevy?: {
    blackHoleID: string;
    waiting: string[];
  } | null;
  /**
   * 达尔文·淘汰：发动时先抽牌库顶 2 张收入手牌，再等达尔文从抽牌后的手牌里选刚好 2 张按顺序放回牌库顶。
   * 对照：卡面「淘汰」（扩展角色，说明书没有收录）
   */
  pendingDarwinReturn?: {
    playerID: string;
  } | null;
  /**
   * 雅典娜·急智：另一同层盗梦者对雅典娜使用行动牌时，该牌在结算前挂起，等雅典娜选择
   * 从弃牌堆选取 1 张收入手牌（或放弃）。应答之后再用同样的 move 与实参重放这次出牌。
   * move / args 是出牌者原样发来的出牌 move 名与实参（可能含展示的死亡宣言等），只存在状态里，不进视图；
   * cardId 是被打出的那张行动牌（出牌本来就公开）。
   * 对照：docs/manual/05-dream-thieves.md:160-170 雅典娜
   */
  pendingAthenaWit?: {
    athenaID: string;
    userID: string;
    cardId: CardID;
    move: string;
    args: unknown[];
  } | null;
  /**
   * 土星·律令：梦主是土星时，别的玩家在出牌阶段打出一张行动牌后、结算之前，该牌挂起，等梦主选择
   * 弃 1 张同名手牌抵消它（并抽 1 张牌），或放过。不论梦主手里有没有同名牌都会挂起，窗口的有无不泄露手牌。
   * 应答之后：放过则用同样的 move 与实参重放这次出牌；抵消则这张牌作废。
   * move / args 是出牌者原样发来的出牌 move 名与实参，只存在状态里，不进视图；cardId 是被打出的那张行动牌（出牌本来就公开）。
   * 对照：docs/manual/06-dream-master.md:168-173 土星·领地
   */
  pendingSaturnDecree?: {
    masterID: string;
    userID: string;
    cardId: CardID;
    move: string;
    args: unknown[];
  } | null;
  /**
   * 掷骰闸门：规则上由玩家掷的骰子，引擎在掷之前停下，等被点名的人各自发 rollDice 报到；
   * 全员报到后才用引擎自己的随机源一次掷完，按 resume 续接原来的结算。点数在报到齐之前不存在。
   * resume 是续接参数，可能含秘密（金星·镜界要弃的手牌），不进视图；其余字段公开。
   * 结构见 moves/diceGate.ts。
   */
  pendingDiceRoll?: PendingDiceRoll | null;
  /** 最近一次掷完的骰子（公开）：按掷骰人列出原始点数，供界面播放与停留展示 */
  lastDiceRoll?: LastDiceRoll | null;
  winner: Faction | null;
  winReason: string | null;
  endTurn: number | null;
  // 出牌追踪（子系统基础设施）
  // 本回合内按时序记录每次成功打出的行动牌 cardId（SHOOT 变体也计入）。
  // 消费方：水星·航路 / 金星·镜界 / 格林射线 等依赖"上一张打出的牌"的能力。
  // 生命周期：turn.onBegin 清空；每个 playXxx move 成功结算后 push。
  playedCardsThisTurn: CardID[];
  /** 最近一次打出的行动牌 cardId（便于 O(1) 查询；同 playedCardsThisTurn 末元素） */
  lastPlayedCardThisTurn: CardID | null;
  /** 最近一次 SHOOT 类行动牌的原始骰值（1-6），供客户端骰子动画使用；非 SHOOT 回合为 null */
  lastShootRoll: number | null;
  /**
   * 移出游戏的牌堆（不入弃牌堆，无法被药剂师 / 火星·战场世界观等回收）。
   * 对照：docs/manual/04-action-cards.md 时间风暴 "使用后此牌移出游戏"
   * 目前用途：
   *  - 时间风暴（使用或弃牌阶段弃掉时）：该牌本身 + 被翻的 10 张牌库顶
   */
  removedFromGame: CardID[];
}

export interface PlayerSetup {
  id: string;
  nickname: string;
  avatarSeed: number;
  type: 'human' | 'bot';
  botLevel?: string;
  faction: Faction;
  characterId: CardID;
  isRevealed: boolean;
  currentLayer: Layer;
  hand: CardID[];
  isAlive: boolean;
  deathTurn: number | null;
  /**
   * 进入迷失层之前所在的层（1-4）；不在迷失层时为 null。
   * 梦主回合开始时的自动复活按它落点，缺失则回落第 1 层。
   * 对照：docs/manual/03-game-flow.md 复活；docs/manual/08-appendix.md 梦主优势
   */
  layerBeforeLimbo?: Layer | null;
  /**
   * 皇城世界观：尚未用掉的「视为 SHOOT」机会数。每收到 1 张贿赂牌 +1，发动一次 -1。
   * 对照：docs/manual/06-dream-master.md 皇城
   */
  imperialShootCharges?: number;
  unlockCount: number;
  shootCount: number;
  bribeReceived: number;
  skillUsedThisTurn: Record<string, number>;
  skillUsedThisGame: Record<string, number>;
  successfulUnlocksThisTurn: number;
  /**
   * 小丑·失控：发动当回合的 discard 阶段强制清空手牌。
   * 记录发动时的 turnNumber；discard 检查时 `armedAtTurn === G.turnNumber` 才强制，弃光后清空标记；
   * 回合号前进后旧值自然失效。
   */
  forcedDiscardArmedAtTurn?: number | null;
}

export interface LayerSetup {
  layer: Layer;
  dreamCardId: CardID | null;
  nightmareId: CardID | null;
  nightmareRevealed: boolean;
  nightmareTriggered: boolean;
  playersInLayer: string[];
  heartLockValue: number;
}

export interface VaultSetup {
  id: string;
  layer: Layer;
  contentType: 'secret' | 'coin' | 'empty';
  isOpened: boolean;
  openedBy: string | null;
}

export interface BribeSetup {
  id: string;
  // 成败：唯一的判断依据；标识与池内顺序都不携带成败，对外的视图必须把它过滤掉
  kind: 'deal' | 'fail';
  status: 'inPool' | 'dealt' | 'deal' | 'shattered';
  heldBy: string | null;
  originalOwnerId: string | null;
}

export interface DeckSetup {
  cards: CardID[];
  discardPile: CardID[];
}

// 创建初始游戏状态
export function createInitialState(options: {
  playerCount: number;
  playerIds: string[];
  nicknames: string[];
  /** 由 Bot 操作的座位号；不给则全是真人 */
  botSeats?: string[];
  rngSeed: string;
  ruleVariant?: string;
  exCardsEnabled?: boolean;
  expansionEnabled?: boolean;
}): SetupState {
  const config = PLAYER_COUNT_CONFIGS[options.playerCount];
  if (!config) {
    throw new Error(`Unsupported player count: ${options.playerCount}`);
  }

  const { playerIds, nicknames, rngSeed } = options;
  const botSeats = options.botSeats ?? [];

  // 初始化玩家
  const players: Record<string, PlayerSetup> = {};
  const playerOrder: string[] = [];
  for (let i = 0; i < playerIds.length; i++) {
    const id = playerIds[i]!;
    players[id] = {
      id,
      nickname: nicknames[i] ?? `Player ${i + 1}`,
      avatarSeed: i ?? 0,
      type: botSeats.includes(id) ? 'bot' : 'human',
      faction: 'thief',
      characterId: '' as CardID,
      isRevealed: false,
      currentLayer: 1 as Layer,
      hand: [],
      isAlive: true,
      deathTurn: null,
      layerBeforeLimbo: null,
      imperialShootCharges: 0,
      unlockCount: 0,
      shootCount: 0,
      bribeReceived: 0,
      skillUsedThisTurn: {},
      skillUsedThisGame: {},
      successfulUnlocksThisTurn: 0,
    };
    playerOrder.push(id);
  }

  // 初始化梦境层 + 梦魇派发
  // 对照：docs/manual/07-nightmare-cards.md / docs/manual/02-game-setup.md
  // MVP：按种子洗牌 6 张梦魇，前 4 张面朝下放到 L1-L4
  const nightmarePool: CardID[] = [
    'nightmare_space_fall',
    'nightmare_despair_storm',
    'nightmare_hunger_bite',
    'nightmare_echo',
    'nightmare_plague',
    'nightmare_vortex',
  ];
  const shuffledNightmares = seededShuffle(nightmarePool, rngSeed, SHUFFLE_LABEL.nightmare);

  const layers: Record<number, LayerSetup> = {};
  for (let l = 1; l <= LAYER_COUNT; l++) {
    layers[l] = {
      layer: l as Layer,
      dreamCardId: null,
      nightmareId: shuffledNightmares[l - 1] ?? null,
      nightmareRevealed: false,
      nightmareTriggered: false,
      playersInLayer: [],
      heartLockValue: config.heartLocks[l - 1]!,
    };
  }
  // 所有玩家初始在第 1 层
  layers[1]!.playersInLayer = [...playerOrder];

  // 初始化金库（每层一个：VAULT_SECRET_COUNT 个秘密 + 其余金币）。
  // 内容与层的对应关系按开局种子的子种子洗乱；标识只按层号分配，
  // 不携带内容信息，避免靠标识或位置推断秘密金库。
  const vaultContents: VaultSetup['contentType'][] = [
    ...Array.from({ length: VAULT_SECRET_COUNT }, () => 'secret' as const),
    ...Array.from({ length: VAULT_COIN_COUNT }, () => 'coin' as const),
  ];
  const shuffledVaultContents = seededShuffle(vaultContents, rngSeed, SHUFFLE_LABEL.vault);
  const vaults: VaultSetup[] = shuffledVaultContents.map((contentType, i) => ({
    id: `vault-${i + 1}`,
    layer: ((i % LAYER_COUNT) + 1) as Layer,
    contentType,
    isOpened: false,
    openedBy: null,
  }));

  return {
    matchId: '',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    rngSeed,
    phase: 'setup',
    turnPhase: 'turnStart',
    turnNumber: 0,
    players,
    playerOrder,
    currentPlayerID: '',
    dreamMasterID: '',
    ruleVariant: options.ruleVariant ?? 'classic',
    exCardsEnabled: options.exCardsEnabled ?? false,
    expansionEnabled: options.expansionEnabled ?? false,
    layers,
    vaults,
    peekedVaultsByPlayer: {},
    bribePool: buildInitialBribePool(rngSeed, config.dealCount, config.shatterCount),
    deck: {
      cards: buildInitialDeck(
        options.expansionEnabled ?? false,
        options.exCardsEnabled ?? false,
        rngSeed,
      ),
      discardPile: [],
    },
    unlockThisTurn: 0,
    maxUnlockPerTurn: 1,
    usedNightmareIds: [],
    moveCounter: 0,
    activeWorldViews: [],
    pendingUnlock: null,
    pendingGraft: null,
    pendingResonance: null,
    pendingGravity: null,
    pendingNightmareUnlock: null,
    pendingNightmareParams: null,
    pendingKillHandover: null,
    pendingShootSkillChoice: null,
    pendingChessTranspose: null,
    shiftSnapshot: null,
    pendingResponseWindow: null,
    pendingPeekDecision: null,
    pendingVaultDecision: null,
    peekReveal: null,
    pendingLibra: null,
    pendingSudgerRolls: null,
    pendingShootMove: null,
    mazeState: null,
    pendingAriesChoice: null,
    pendingVirgoChoice: null,
    pendingShootResponse: null,
    pendingBlackHoleLevy: null,
    pendingDarwinReturn: null,
    pendingAthenaWit: null,
    pendingSaturnDecree: null,
    pendingDiceRoll: null,
    lastDiceRoll: null,
    winner: null,
    winReason: null,
    endTurn: null,
    playedCardsThisTurn: [],
    lastPlayedCardThisTurn: null,
    lastShootRoll: null,
    removedFromGame: [],
  };
}
