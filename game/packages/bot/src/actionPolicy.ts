// Bot 在自己回合出牌阶段的出牌策略（纯函数）
//
// 只吃「按该 Bot 座位裁剪的视图」，不接触完整状态：他人手牌内容、未获知的金库、牌库顺序、
// 未公开的贿赂结果、他人未翻开的角色一律用不到。输出是按优先级排好的候选出牌；
// 候选是否合法由调用方用运行器试跑判定，策略本身不假定规则一定允许。
//
// 以行动牌为主，也为阿波罗评估日冕借用的主动技能。
// 规则对照：docs/manual/04-action-cards.md

import {
  HAND_LIMIT,
  MASTER_FREE_MOVE_KEY,
  fortressColdnessChancesLeft,
  type MatchView,
  type PlayerView,
} from '@icgame/game-engine';
import { isSameNameCard, type CardID } from '@icgame/shared';

/** 一条候选出牌 */
export interface PlannedPlay {
  move: string;
  args: unknown[];
  /** 给日志看的简短说明 */
  why: string;
}

/** 一个 Bot 一回合最多打出的行动牌张数 */
export const MAX_PLAYS_PER_TURN = 4;

/** 牌 id */
const CARD = {
  unlock: 'action_unlock',
  creation: 'action_creation',
  peek: 'action_dream_peek',
  kick: 'action_kick',
  pull: 'action_telekinesis',
  storm: 'action_time_storm',
  transit: 'action_dream_transit',
  shootTransit: 'action_shoot_dream_transit',
} as const;

/**
 * 同层 SHOOT 类牌，强的在前：爆甲螺旋 / 炸裂弹头 / 刺客之王都比普通 SHOOT 更容易击杀或驱逐。
 * 对照：docs/manual/04-action-cards.md SHOOT 各变体
 */
const SAME_LAYER_SHOOTS: readonly { move: string; card: string; label: string }[] = [
  { move: 'playShootDrill', card: 'action_shoot_drill', label: 'SHOOT·爆甲螺旋' },
  { move: 'playShootBurst', card: 'action_shoot_burst', label: 'SHOOT·炸裂弹头' },
  { move: 'playShootAssassin', card: 'action_shoot_assassin', label: 'SHOOT·刺客之王' },
  { move: 'playShoot', card: 'action_shoot', label: 'SHOOT' },
];

/** 层号 1–4 才是活人所在的梦境层；0 是迷失层 */
function inDream(player: PlayerView): boolean {
  return player.isAlive && player.currentLayer >= 1 && player.currentLayer <= 4;
}

/** 相邻层（1 与 4 不相连，不会走进迷失层） */
function adjacentLayers(layer: number): number[] {
  return [layer - 1, layer + 1].filter((l) => l >= 1 && l <= 4);
}

/** 只考虑座位能看见的敌人。解封多、手牌多的盗梦者优先。 */
function visibleThieves(view: MatchView, me: PlayerView): PlayerView[] {
  return Object.values(view.players)
    .filter(
      (p) => p.id !== me.id && p.id !== view.dreamMasterID && p.faction === 'thief' && inDream(p),
    )
    .sort((a, b) => b.unlockCount - a.unlockCount || b.handCount - a.handCount);
}

function openLock(view: MatchView, layer: number): number {
  return view.vaults.some((v) => v.layer === layer && !v.isOpened)
    ? (view.layers[layer]?.heartLockValue ?? 0)
    : 0;
}

/** 座位自己记得的秘密金库；已打开的金库没有进攻价值。 */
function secretLayer(view: MatchView): number | undefined {
  return view.vaults.find((v) => !v.isOpened && view.knownVaults[v.layer] === 'secret')?.layer;
}

function transitPlan(hand: readonly string[], layer: number, why: string): PlannedPlay[] {
  if (hand.includes(CARD.transit))
    return [{ move: 'playDreamTransit', args: [CARD.transit, layer], why }];
  if (hand.includes(CARD.shootTransit)) {
    return [{ move: 'playShootDreamTransit', args: [CARD.shootTransit, 'transit', layer], why }];
  }
  return [];
}

function shootCandidates(
  hand: readonly string[],
  targetID: string,
  whyPrefix: string,
): PlannedPlay[] {
  const out: PlannedPlay[] = [];
  for (const s of SAME_LAYER_SHOOTS) {
    if (hand.includes(s.card)) {
      out.push({
        move: s.move,
        args: [targetID, s.card],
        why: `${whyPrefix}：${s.label} 射 ${targetID}`,
      });
    }
  }
  if (hand.includes(CARD.shootTransit)) {
    out.push({
      move: 'playShootDreamTransit',
      args: [CARD.shootTransit, 'shoot', targetID],
      why: `${whyPrefix}：SHOOT·梦境穿梭剂（射击）射 ${targetID}`,
    });
  }
  return out;
}

/** 策略里写死的全部牌 id（供与卡牌配置对账） */
export const POLICY_CARD_IDS: readonly string[] = [
  ...Object.values(CARD),
  ...SAME_LAYER_SHOOTS.map((s) => s.card),
];

/** 优先保留的通用手牌；换位、牵引等依赖盘面的牌可用作代价 */
const KEEP_CARDS: ReadonlySet<string> = new Set([
  CARD.unlock,
  CARD.creation,
  CARD.transit,
  CARD.shootTransit,
  ...SAME_LAYER_SHOOTS.map((s) => s.card),
]);

/**
 * 复活付代价时一张牌的价值（越小越先弃）：
 * 0 依赖特定盘面或暂未使用的牌；1 重复的第 2 张及以后（同名牌各留一张）；2 凭空造物 / 梦境穿梭剂；3 SHOOT 类；4 解封。
 * 重复牌的价值取 min(原价值, 1)。
 */
export function cardValues(hand: readonly string[]): number[] {
  const seen = new Map<string, number>();
  return hand.map((c) => {
    const base = !KEEP_CARDS.has(c)
      ? 0
      : c === CARD.unlock
        ? 4
        : c === CARD.creation || c === CARD.transit
          ? 2
          : 3;
    const n = seen.get(c) ?? 0;
    seen.set(c, n + 1);
    return n > 0 ? Math.min(base, 1) : base;
  });
}

/** 价值最低的 count 张牌（按价值升序、同价值保持手牌顺序）；maxValue 给出时只在价值不超过它的牌里挑，不够返回 null */
export function cheapestCards(
  hand: readonly string[],
  count: number,
  maxValue = 4,
): string[] | null {
  const values = cardValues(hand);
  const picked = hand
    .map((card, i) => ({ card, v: values[i]!, i }))
    .filter((x) => x.v <= maxValue)
    .sort((a, b) => a.v - b.v || a.i - b.i)
    .slice(0, count);
  return picked.length === count ? picked.map((x) => x.card) : null;
}

/** 复活的代价候选：基础规则弃 2 张；手里有梦境穿梭剂时再给一个「只弃它」的候选（密道世界观，引擎会拒掉不适用的那个） */
function reviveCosts(hand: readonly string[], maxValue: number): string[][] {
  const out: string[][] = [];
  const basic = cheapestCards(hand, 2, maxValue);
  if (basic) out.push(basic);
  if (hand.includes(CARD.transit)) out.push([CARD.transit]);
  return out;
}

/** 复活的牌价值上限：复活同伴不动用 SHOOT 类与解封（价值 3 及以上），保住战斗力 */
const ALLY_REVIVE_MAX_VALUE = 2;

/** 同层没人时，朝敌人走一步。免费移动可接力穿梭，手牌只用于进入已有目标的相邻层。 */
function pursue(
  me: PlayerView,
  enemies: PlayerView[],
  view: MatchView,
  hand: readonly string[],
  freeMove: boolean,
): PlannedPlay[] {
  if (!enemies.length || enemies.some((p) => p.currentLayer === me.currentLayer)) return [];
  const layers = adjacentLayers(me.currentLayer)
    .map((layer) => ({
      layer,
      people: enemies.filter((p) => p.currentLayer === layer).length,
      distance: Math.min(...enemies.map((p) => Math.abs(p.currentLayer - layer))),
    }))
    .filter(({ layer }) =>
      enemies.some(
        (p) => Math.abs(p.currentLayer - layer) < Math.abs(p.currentLayer - me.currentLayer),
      ),
    )
    .sort(
      (a, b) =>
        b.people - a.people ||
        a.distance - b.distance ||
        view.layers[a.layer]!.heartLockValue - view.layers[b.layer]!.heartLockValue ||
        a.layer - b.layer,
    );
  const out: PlannedPlay[] = [];
  if (freeMove && !me.skillUsedThisTurn?.[MASTER_FREE_MOVE_KEY]) {
    for (const { layer } of layers)
      out.push({
        move: 'dreamMasterMove',
        args: [layer],
        why: `免费移动到第 ${layer} 层接近盗梦者`,
      });
  }
  for (const { layer, people } of layers) {
    if (people) out.push(...transitPlan(hand, layer, `穿梭到第 ${layer} 层牵制盗梦者`));
  }
  return out;
}

function thiefPlan(view: MatchView, me: PlayerView, hand: readonly string[]): PlannedPlay[] {
  const out: PlannedPlay[] = [];
  const layer = view.layers[me.currentLayer];
  const lock = layer?.heartLockValue ?? 0;

  const secret = secretLayer(view);
  const master = view.players[view.dreamMasterID]!;
  const others = Object.values(view.players).filter((p) => p.id !== me.id && inDream(p));
  const canKick = hand.includes(CARD.kick);
  const canPull = hand.includes(CARD.pull);
  const onCriticalLayer = (layer: number) =>
    layer === secret || (openLock(view, layer) > 0 && openLock(view, layer) <= 2);

  // 已知秘密在异层：能直达就先走，否则沿相邻层接近。
  if (secret !== undefined && secret !== me.currentLayer) {
    if (canKick) {
      const atSecret =
        others.find((p) => p.currentLayer === secret && p.id === master.id) ??
        others.find((p) => p.currentLayer === secret && hand.includes(CARD.unlock));
      if (atSecret)
        out.push({ move: 'playKick', args: [CARD.kick, atSecret.id], why: '换位直达已知秘密金库' });
    }
    const next = me.currentLayer + Math.sign(secret - me.currentLayer);
    out.push(...transitPlan(hand, next, `前往已知秘密金库所在的第 ${secret} 层`));
  }

  // 所在层心锁未清：解封
  if (lock > 0 && hand.includes(CARD.unlock)) {
    out.push({
      move: 'playUnlock',
      args: [CARD.unlock],
      why: `所在层 ${me.currentLayer} 心锁 ${lock}，解封`,
    });
  }

  // 复活迷失层里的同伴（对外同为盗梦者，视图里看得到）：代价只用不重要的牌
  const allies = view.playerOrder.filter((id) => {
    const p = view.players[id];
    return (
      p !== undefined &&
      !p.isAlive &&
      id !== me.id &&
      id !== view.dreamMasterID &&
      p.faction === me.faction
    );
  });
  for (const id of allies) {
    for (const cost of reviveCosts(hand, ALLY_REVIVE_MAX_VALUE)) {
      out.push({
        move: 'playRevive',
        args: [id, cost],
        why: `复活迷失层的同伴 ${id}，弃 ${cost.join('、')}`,
      });
    }
  }

  // 抽牌类：白赚手牌
  if (hand.includes(CARD.creation)) {
    out.push({ move: 'playCreation', args: [CARD.creation], why: '凭空造物，抽 2 张' });
  }

  // 与梦主同层：射梦主
  if (master && inDream(master) && master.currentLayer === me.currentLayer) {
    out.push(...shootCandidates(hand, master.id, '与梦主同层'));
  }

  // 窥视未知金库，选心锁最少的一层；同等优先级时看距离最近的。
  if (hand.includes(CARD.peek) && secret === undefined) {
    const unknown = view.vaults
      .filter((v) => !v.isOpened && view.knownVaults[v.layer] === undefined)
      .sort(
        (a, b) =>
          openLock(view, a.layer) - openLock(view, b.layer) ||
          Math.abs(me.currentLayer - a.layer) - Math.abs(me.currentLayer - b.layer),
      );
    if (unknown[0])
      out.push({
        move: 'playPeek',
        args: [CARD.peek, unknown[0].layer],
        why: '窥视心锁较少的未知金库',
      });
  }
  if (
    inDream(master) &&
    me.currentLayer !== master.currentLayer &&
    onCriticalLayer(master.currentLayer) &&
    !onCriticalLayer(me.currentLayer)
  ) {
    if (canKick)
      out.push({ move: 'playKick', args: [CARD.kick, master.id], why: '换入关键层并把梦主调离' });
    if (
      canPull &&
      others.some((p) => p.faction === 'thief' && p.currentLayer === master.currentLayer)
    ) {
      out.push({
        move: 'playTelekinesis',
        args: [CARD.pull, master.id],
        why: '把梦主拉离同伴正在争夺的金库',
      });
    }
  }
  if (canKick && secret === undefined) {
    const betterLayer = others
      .filter((p) => {
        const targetLock = openLock(view, p.currentLayer);
        return (
          p.id !== master.id &&
          p.currentLayer !== me.currentLayer &&
          (!inDream(master) || master.currentLayer !== p.currentLayer) &&
          targetLock > 0 &&
          targetLock <= 2 &&
          (lock === 0 || targetLock < lock || me.currentLayer === master.currentLayer)
        );
      })
      .sort(
        (a, b) =>
          openLock(view, a.currentLayer) - openLock(view, b.currentLayer) ||
          a.handCount - b.handCount,
      )[0];
    if (betterLayer)
      out.push({
        move: 'playKick',
        args: [CARD.kick, betterLayer.id],
        why: '与异层玩家换位，前往梦主不在的低锁金库',
      });
  }
  if (canPull && onCriticalLayer(me.currentLayer)) {
    const ally = others.find(
      (p) =>
        p.faction === 'thief' &&
        p.id !== master.id &&
        p.currentLayer !== me.currentLayer &&
        !onCriticalLayer(p.currentLayer) &&
        p.handCount > 0,
    );
    if (ally)
      out.push({ move: 'playTelekinesis', args: [CARD.pull, ally.id], why: '拉同伴前来解封' });
  }

  if (lock === 0 && secret === undefined) {
    const targets = adjacentLayers(me.currentLayer)
      .filter((l) => openLock(view, l) > 0)
      .sort((a, b) => b - a);
    for (const target of targets)
      out.push(...transitPlan(hand, target, `前往仍有心锁的第 ${target} 层`));
  }
  return out;
}

/** 梦主和背叛者共享对敌判断，只有梦主能免费移动、调动盗梦者和打时间风暴。 */
function masterSidePlan(view: MatchView, me: PlayerView, hand: readonly string[]): PlannedPlay[] {
  const master = me.id === view.dreamMasterID;
  const enemies = visibleThieves(view, me);
  const out: PlannedPlay[] = [];
  const storm = master && hand.includes(CARD.storm) && view.deck.cardCount > 0;
  const stormPlay = {
    move: 'playTimeStorm',
    args: [CARD.storm],
    why: '时间风暴消耗牌库，推进梦主胜利',
  };
  if (storm && view.deck.cardCount <= 10) out.push(stormPlay);
  if (master) {
    // 换位能直接把威胁者移出即将打开的金库；先免费追过去就会错过换位机会。
    if (hand.includes(CARD.kick)) {
      const here = openLock(view, me.currentLayer);
      const target = enemies.find((p) => {
        const lock = openLock(view, p.currentLayer);
        return (
          p.currentLayer !== me.currentLayer && lock > 0 && lock <= 2 && (here === 0 || here > lock)
        );
      });
      if (target)
        out.push({
          move: 'playKick',
          args: [CARD.kick, target.id],
          why: '把盗梦者换离心锁较少的金库',
        });
    }
    out.push(...pursue(me, enemies, view, hand, true));
  }
  if (hand.includes(CARD.creation)) {
    out.push({ move: 'playCreation', args: [CARD.creation], why: '凭空造物，抽 2 张' });
  }
  const together = enemies.filter((p) => p.currentLayer === me.currentLayer);
  for (const target of together) out.push(...shootCandidates(hand, target.id, '牵制同层盗梦者'));
  if (!master) out.push(...pursue(me, enemies, view, hand, false));
  if (
    master &&
    !together.length &&
    enemies[0] &&
    hand.includes(CARD.pull) &&
    shootCandidates(hand, enemies[0].id, '').length
  ) {
    out.push({
      move: 'playTelekinesis',
      args: [CARD.pull, enemies[0].id],
      why: '把威胁最大的盗梦者拉到同层准备射击',
    });
  }
  if (storm && view.deck.cardCount > 10) out.push(stormPlay);
  return out;
}

/** 日冕的目标与代价只从座位视图选择。对照 docs/manual/05-dream-thieves.md:13-16。 */
function coronaPlays(view: MatchView, me: PlayerView, hand: readonly string[]): PlannedPlay[] {
  if (me.characterId !== 'thief_apollo' || view.mazeState?.mazedPlayerID === me.id) return [];
  const master = view.players[view.dreamMasterID];
  const masterSide = me.faction === 'master';
  const enemies = masterSide
    ? visibleThieves(view, me)
    : Object.values(view.players).filter(
        (p) =>
          p.id !== me.id && p.id !== view.dreamMasterID && p.faction === 'master' && inDream(p),
      );
  const firstEnemy = enemies.find((p) => p.id !== view.mazeState?.mazedPlayerID);
  switch (master?.characterId) {
    case 'dm_pluto_hell': {
      // 盗梦者只在自己缺牌时用；背叛者优先保留手牌，避免给对手补牌。
      const cost = cheapestCards(hand, 1)?.[0];
      return !masterSide && hand.length === 1 && cost && view.deck.cardCount > 2
        ? [{ move: 'usePlutoBurning', args: [cost], why: '业火给自己补牌' }]
        : [];
    }
    case 'dm_mars_battlefield': {
      const storm = Object.values(view.layers).find(
        (l) => l.nightmareId === 'nightmare_despair_storm',
      );
      return masterSide && hand.includes(CARD.unlock) && storm
        ? [{ move: 'useMarsKill', args: [storm.layer], why: '杀戮发动已知的绝望风暴' }]
        : [];
    }
    case 'dm_secret_passage':
      return firstEnemy && hand.includes(CARD.transit)
        ? [
            {
              move: 'playSecretPassageTeleport',
              args: [firstEnemy.id, CARD.transit],
              why: '传送对立阵营玩家',
            },
          ]
        : [];
    case 'dm_uranus_firmament': {
      const secret = secretLayer(view);
      if (!masterSide && secret !== undefined && me.currentLayer !== secret) {
        return [{ move: 'useUranusPower', args: [me.id, secret], why: '权力移动到已知秘密金库' }];
      }
      const layer = [1, 2, 3, 4].find(
        (l) => l !== firstEnemy?.currentLayer && openLock(view, l) === 0,
      );
      return firstEnemy && openLock(view, firstEnemy.currentLayer) > 0 && layer !== undefined
        ? [
            {
              move: 'useUranusPower',
              args: [firstEnemy.id, layer],
              why: '权力将对手移离未开的金库',
            },
          ]
        : [];
    }
    case 'dm_venus_mirror':
      return hand.length > 0 && view.playedCardsThisTurn.length === 0
        ? [{ move: 'useVenusDouble', args: [[...hand]], why: '重影在出牌前取得同名牌' }]
        : [];
    case 'dm_fortress':
      return firstEnemy && fortressColdnessChancesLeft(me.skillUsedThisTurn ?? {}) > 0
        ? [{ move: 'useFortressColdness', args: [firstEnemy.id], why: '换层后发动冷酷' }]
        : [];
    default:
      return [];
  }
}

/**
 * 该 Bot 在出牌阶段此刻可以尝试的出牌，按优先级排序；没有可打的返回空数组。
 * 不判断每回合张数上限，也不判断规则是否允许（由调用方试跑）。
 */
export function planActionPlays(view: MatchView, botID: string): PlannedPlay[] {
  if (view.turnPhase !== 'action' || view.currentPlayerID !== botID) return [];
  const me = view.players[botID];
  if (!me || me.hand === null) return [];
  // 迷失层里除了复活自己什么都不能做（梦主在自己回合开始时自动复活，不走这里）
  if (!me.isAlive) {
    if (botID === view.dreamMasterID) return [];
    return reviveCosts(me.hand, 4).map((cost) => ({
      move: 'playRevive',
      args: [null, cost],
      why: `在迷失层，弃 ${cost.join('、')} 复活自己`,
    }));
  }
  if (!inDream(me)) return [];
  const activeSkills = coronaPlays(view, me, me.hand);
  const cards =
    botID === view.dreamMasterID || me.faction === 'master'
      ? masterSidePlan(view, me, me.hand)
      : thiefPlan(view, me, me.hand);
  return [...activeSkills, ...cards];
}

/** 解封响应窗口的来源标识：打出解封的效果① */
const UNLOCK_EFFECT_1 = 'action_unlock_effect_1';

/**
 * 解封响应窗口里，轮到该座位时的应答候选：手里有解封，且打出解封的人在自己看得到的信息里是对立阵营，
 * 就用解封效果②抵消。未翻开的他人在视图里一律显示为盗梦者，所以：梦主（或自己已站在梦主方）抵消盗梦者的解封，
 * 盗梦者只会抵消已翻开的梦主方（背叛者）的解封，同阵营与判断不了的一律不抵消。
 * 对照：docs/manual/04-action-cards.md 解封 效果②
 */
function unlockResponsePlan(
  view: MatchView,
  me: PlayerView,
  hand: readonly string[],
): PlannedPlay[] {
  const window = view.pendingResponseWindow;
  const unlock = view.pendingUnlock;
  if (!window || !unlock || window.sourceAbilityID !== UNLOCK_EFFECT_1) return [];
  if (!window.responders.includes(me.id) || window.responded.includes(me.id)) return [];
  if (!hand.includes(CARD.unlock)) return [];
  const user = view.players[unlock.playerID];
  if (!user || user.id === me.id || user.faction === me.faction) return [];
  // 背叛者公开打出抵消会暴露立场，只在金库即将开启或正在解封已知秘密时干预。
  if (me.faction === 'master' && me.id !== view.dreamMasterID) {
    const lock = openLock(view, unlock.layer);
    const contested = user.unlockCount >= 2 || view.vaults.some((v) => v.isOpened);
    if (view.knownVaults[unlock.layer] !== 'secret' && lock !== 1 && !(lock === 2 && contested))
      return [];
  }
  return [
    {
      move: 'respondCancelUnlock',
      args: [],
      why: `${unlock.playerID} 的解封是对立阵营打出的，用解封抵消`,
    },
  ];
}

/**
 * 土星·律令窗口里被点名玩家的应答候选：手里有与被打出的牌同名的牌，就弃 1 张抵消，完全相同的 id 优先。
 * 没有同名牌时返回空数组，调用方回到「放过」。
 * 对照：docs/manual/06-dream-master.md 土星·领地 律令
 */
function decreePlan(view: MatchView, me: PlayerView, hand: readonly string[]): PlannedPlay[] {
  const pending = view.pendingSaturnDecree;
  if (!pending || pending.masterID !== me.id) return [];
  const played = pending.cardId;
  const ids = [...new Set(hand)].filter((c) => isSameNameCard(c as CardID, played));
  ids.sort((a, b) => Number(b === played) - Number(a === played));
  return ids.map((id) => ({
    move: 'respondSaturnDecree',
    args: [id],
    why: `律令：弃 ${id} 抵消 ${pending.userID} 打出的 ${played}`,
  }));
}

/**
 * 该座位此刻应答时可以尝试的动作，按优先级排序；没有就返回空数组（调用方保持放弃 / 放过）。
 * 只有点名的座位能作决定。
 */
export function planResponses(view: MatchView, botID: string): PlannedPlay[] {
  const me = view.players[botID];
  if (!me || !me.isAlive || me.hand === null) return [];
  const shoot = view.pendingShootResponse;
  if (shoot?.targetPlayerID === botID) {
    if (shoot.responseType === 'pisces' && me.currentLayer >= 2 && me.currentLayer <= 4) {
      return [{ move: 'respondShootEvade', args: [], why: '退到数字较小的相邻梦境层以忽略射击' }];
    }
    if (shoot.responseType === 'terrorist' && me.hand.length >= 4) {
      const cost = cheapestCards(me.hand, 1, 1);
      if (cost)
        return [{ move: 'respondTerroristDiscard', args: cost, why: '弃廉价牌免除点数惩罚' }];
    }
    return [];
  }
  if (view.pendingVirgoChoice?.virgoID === botID) {
    const deadAlly = Object.values(view.players).find(
      (p) => !p.isAlive && p.faction === me.faction,
    );
    if (deadAlly)
      return [
        {
          move: 'respondVirgoPerfect',
          args: ['revive', { targetID: deadAlly.id }],
          why: '完美复活同阵营角色',
        },
      ];
    if (me.hand.length < HAND_LIMIT && view.deck.cardCount > (me.faction === 'thief' ? 2 : 0)) {
      return [{ move: 'respondVirgoPerfect', args: ['draw_two'], why: '完美补充手牌' }];
    }
    const target =
      me.faction === 'thief'
        ? (secretLayer(view) ??
          view.vaults
            .filter((v) => !v.isOpened && openLock(view, v.layer) > 0)
            .sort(
              (a, b) =>
                openLock(view, a.layer) - openLock(view, b.layer) ||
                Number(b.layer === me.currentLayer) - Number(a.layer === me.currentLayer),
            )[0]?.layer)
        : visibleThieves(view, me)[0]?.currentLayer;
    if (target !== undefined && target !== me.currentLayer) {
      return [
        {
          move: 'respondVirgoPerfect',
          args: ['teleport', { layer: target }],
          why: '完美移动到有目标的梦境层',
        },
      ];
    }
    return [];
  }
  if (view.pendingAthenaWit?.athenaID === botID) {
    const pile = view.deck.discardPile;
    const values = cardValues([...me.hand, ...pile]).slice(me.hand.length);
    const card = pile[values.indexOf(Math.max(...values))];
    return card
      ? [{ move: 'respondAthenaWit', args: [card], why: '急智收取弃牌堆中对手牌补益最大的牌' }]
      : [];
  }
  return [...unlockResponsePlan(view, me, me.hand), ...decreePlan(view, me, me.hand)];
}
