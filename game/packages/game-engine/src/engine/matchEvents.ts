// 对局事件：对比一步之前与之后的状态，推导这一步产生的领域事件
//
// 事件是从状态变化推导出来的，所以拿不到「为什么」（例如某次移层是因为哪张牌）；
// 需要原因时由同一步的 move 事件与 card_played 事件提供上下文。
// 私密内容与对局视图保持一致：事件不能比视图多给——
//   - 抽到哪些牌只给本人；贿赂牌成败只给持有者；
//   - 没翻开就被弃掉的梦魇只给梦主；未翻开玩家的角色在翻开之前不出现；
//   - 弃牌堆、打出的牌、骰值、心锁、所在层、金库内容（打开后）都是公开的。
// 一步之内同一种事件有多条时，按 playerOrder 顺序（层按层号、金库与贿赂牌按下标）输出，保证确定性。
// 对照：docs/manual/03-game-flow.md 回合流程 / 贿赂；docs/manual/04-action-cards.md SHOOT、解封

import type { CardID } from '@icgame/shared';
import type { MatchEvent, MoveRequest, RunnerCtx } from '../runner/matchRunner.js';
import type { SetupState } from '../setup.js';
import { listAwaiting } from './actionRights.js';
import { matchOutcome } from './outcome.js';

type DescribedEvent = Omit<MatchEvent, 'stateID' | 'index'>;

interface DescribeArgs {
  before: SetupState;
  after: SetupState;
  ctxBefore: RunnerCtx;
  ctxAfter: RunnerCtx;
  request: MoveRequest;
}

/** 多重集差：after 里比 before 多出来的牌（保持 after 里的顺序） */
function addedCards(before: readonly CardID[], after: readonly CardID[]): CardID[] {
  const remaining = new Map<CardID, number>();
  for (const c of before) remaining.set(c, (remaining.get(c) ?? 0) + 1);
  const added: CardID[] = [];
  for (const c of after) {
    const n = remaining.get(c) ?? 0;
    if (n > 0) remaining.set(c, n - 1);
    else added.push(c);
  }
  return added;
}

/**
 * 按 playerOrder 把一组牌认到离开各人手牌的牌上，返回每人认到几张；认到的牌从 leftHand 里扣掉，
 * 后面的推导（转牌、放回牌库）不会重复认领。认不到的（翻开的牌库顶等）不算在任何人头上
 */
function takeFromHands(
  order: readonly string[],
  leftHand: Map<string, CardID[]>,
  cards: readonly CardID[],
): { player: string; count: number }[] {
  const from: { player: string; count: number }[] = [];
  const rest = [...cards];
  for (const id of order) {
    const left = leftHand.get(id) ?? [];
    let count = 0;
    for (let i = left.length - 1; i >= 0; i--) {
      const at = rest.indexOf(left[i]!);
      if (at < 0) continue;
      rest.splice(at, 1);
      left.splice(i, 1);
      count += 1;
    }
    if (count > 0) from.push({ player: id, count });
  }
  return from;
}

/** 层号按数值升序 */
function layerKeys(G: SetupState): number[] {
  return Object.keys(G.layers)
    .map(Number)
    .sort((a, b) => a - b);
}

/** 本步新打出的牌：同一回合内取新增部分；回合换了说明列表被清空过，取清空后留下的 */
function newlyPlayed(before: SetupState, after: SetupState): CardID[] {
  const b = before.playedCardsThisTurn;
  const a = after.playedCardsThisTurn;
  if (before.turnNumber === after.turnNumber) return a.slice(b.length);
  return a.slice();
}

/**
 * 等待事项里「行动者身份在视图中被遮蔽」的字段。
 * 必须与 matchView.ts 中把 ariesID / virgoID 只给本人的遮蔽保持一致：
 * 视图遮住谁，事件就不能在公开部分点名谁（真实行动者放进 secret，只给他们本人）。
 */
export const MASKED_ACTOR_FIELDS: ReadonlySet<string> = new Set([
  'pendingAriesChoice',
  'pendingVirgoChoice',
  'pendingAthenaWit',
]);

export function describeMatchEvents(args: DescribeArgs): DescribedEvent[] {
  const { before, after, ctxBefore, ctxAfter, request } = args;
  // 急智和律令放过后，重放出牌或解封抵消。动作者归到打出牌的人。
  const played = after.playedCardsThisTurn.length > before.playedCardsThisTurn.length;
  const replayed =
    played &&
    request.move === 'respondAthenaWit' &&
    before.pendingAthenaWit &&
    !after.pendingAthenaWit
      ? before.pendingAthenaWit.userID
      : request.move === 'respondSaturnDecree' &&
          before.pendingSaturnDecree &&
          (played || before.pendingSaturnDecree.move === 'respondCancelUnlock') &&
          !after.pendingSaturnDecree &&
          request.args[0] === null
        ? before.pendingSaturnDecree.userID
        : null;
  // 土星梦主弃牌抵消：这一步的动作者是梦主（弃牌、抽牌），被作废的那张牌仍记在出牌者名下
  const countered =
    request.move === 'respondSaturnDecree' &&
    before.pendingSaturnDecree &&
    !after.pendingSaturnDecree &&
    request.args[0] !== null
      ? before.pendingSaturnDecree
      : null;
  const mover = replayed ?? request.playerID;
  const playedBy = countered ? countered.userID : mover;
  const events: DescribedEvent[] = [];
  const order = after.playerOrder;

  // turn_started
  if (before.turnNumber !== after.turnNumber || before.currentPlayerID !== after.currentPlayerID) {
    events.push({
      kind: 'turn_started',
      actor: null,
      data: { turn: after.turnNumber, owner: after.currentPlayerID },
    });
  }

  // phase_changed
  if (before.turnPhase !== after.turnPhase) {
    events.push({ kind: 'phase_changed', actor: mover, data: { phase: after.turnPhase } });
  }

  // cards_drawn：本步从牌库进到某玩家手里的牌。
  // 先算离开牌库的牌（发生重洗时，候选还要加上重洗前的弃牌堆）；再对每名玩家，
  // 用「手牌新增的牌」与「离开牌库的牌」求交，求交的结果就是他抽到的牌，count 与 secret.cards 恒等。
  // 别的玩家转来的牌不在离开牌库的牌里，所以不会被算成抽牌。
  // 本步打出、弃掉的牌先从发起者的原手牌里扣掉再比较，所以同一步里打出（或弃掉）一张 X 又抽到一张 X 也不会少算；
  // 已知局限：别的玩家弃掉的牌若与发起者手里的牌同种，且同种牌也被抽走，可能多算。
  const playedNow = newlyPlayed(before, after);
  const discarded = addedCards(before.deck.discardPile, after.deck.discardPile);
  // 打出后移出游戏的牌（时间风暴）不进弃牌堆，不用从新增里扣：
  // 否则翻开的牌里恰好还有一张同名风暴时，会被错当成打出的那张扣掉
  const removedNow = addedCards(before.removedFromGame, after.removedFromGame);
  for (const card of playedNow) {
    const gone = removedNow.indexOf(card);
    if (gone >= 0) {
      removedNow.splice(gone, 1);
      continue;
    }
    const at = discarded.indexOf(card);
    if (at >= 0) discarded.splice(at, 1);
  }
  const leftDeck = addedCards(after.deck.cards, before.deck.cards);
  const reshuffled = addedCards(before.deck.cards, after.deck.cards).length > 0;
  /** 每名玩家本步抽到的牌，后面推导转牌时要扣掉 */
  const drawnBy = new Map<string, CardID[]>();
  let pool = reshuffled
    ? addedCards(after.deck.cards, [...before.deck.cards, ...before.deck.discardPile])
    : leftDeck;
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (!was || !now || pool.length === 0) continue;
    const baseline = [...was.hand];
    // 本步从这名玩家手里离开的牌：一般是动作者打出、弃掉的牌；
    // 律令抵消时打出的牌来自出牌者、弃掉的牌（含触发后移出游戏的时间风暴）来自梦主，各扣各的
    const spent = countered
      ? id === countered.masterID
        ? [...discarded, ...removedNow]
        : id === countered.userID
          ? playedNow
          : []
      : id === mover
        ? [...playedNow, ...discarded]
        : [];
    for (const card of spent) {
      const at = baseline.indexOf(card);
      if (at >= 0) baseline.splice(at, 1);
    }
    const gained = addedCards(baseline, now.hand);
    const drawn: CardID[] = [];
    const rest = [...pool];
    for (const card of gained) {
      const at = rest.indexOf(card);
      if (at >= 0) {
        rest.splice(at, 1);
        drawn.push(card);
      }
    }
    pool = rest;
    if (drawn.length === 0) continue;
    drawnBy.set(id, drawn);
    events.push({
      kind: 'cards_drawn',
      actor: mover,
      data: { player: id, count: drawn.length },
      secret: { to: [id], data: { cards: drawn } },
    });
  }

  // card_played
  const playedCards = playedNow;
  for (const card of playedCards) {
    events.push({ kind: 'card_played', actor: playedBy, data: { player: playedBy, card } });
  }

  // 窥视层数公开，金库内容仍只通过本人视图交付；梦主决策后不重复通知。
  const vaultPeek =
    after.pendingPeekDecision ??
    (after.peekReveal?.revealKind === 'vault'
      ? { peekerID: after.peekReveal.peekerID, targetLayer: after.peekReveal.vaultLayer }
      : null);
  if (vaultPeek && !before.pendingPeekDecision && !before.peekReveal) {
    events.push({
      kind: 'vault_peeked',
      actor: vaultPeek.peekerID,
      data: { player: vaultPeek.peekerID, layer: vaultPeek.targetLayer },
    });
  }

  // 每名玩家本步离开手牌、且不是打出的牌（弃掉、交给别人、放回牌库等），用于推导弃牌来源与转牌
  const leftHand = new Map<string, CardID[]>();
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (!was || !now) continue;
    const left = addedCards(now.hand, was.hand);
    if (id === playedBy) {
      for (const card of playedNow) {
        const at = left.indexOf(card);
        if (at >= 0) left.splice(at, 1);
      }
    }
    leftHand.set(id, left);
  }

  // cards_discarded：见上，弃牌堆里新增的牌去掉本步打出的牌（打出的牌由 card_played 表达）；
  // from 按 playerOrder 写明每张牌来自谁的手牌，不是从手牌弃掉的（翻开的牌库顶等）不计
  if (discarded.length > 0) {
    events.push({
      kind: 'cards_discarded',
      actor: mover,
      data: {
        count: discarded.length,
        cards: discarded,
        from: takeFromHands(order, leftHand, discarded),
      },
    });
  }

  // cards_removed：本步移出游戏的牌（弃掉时间风暴时风暴本身），不含打出的那张（由 card_played 表达）；
  // 移出游戏的牌公开，from 写明来自谁的手牌
  if (removedNow.length > 0) {
    events.push({
      kind: 'cards_removed',
      actor: mover,
      data: { cards: removedNow.slice(), from: takeFromHands(order, leftHand, removedNow) },
    });
  }

  // cards_returned：本步从手牌放回牌库的牌（嫁接、达尔文·淘汰、空间女王）。
  // 牌库里新增的牌恰是某人离开手牌的牌；张数公开，是哪几张只给本人（与手牌的可见范围一致）
  // 牌库多了牌而弃牌堆变少，是弃牌堆洗回牌库，不是放回
  const refilled = reshuffled && after.deck.discardPile.length < before.deck.discardPile.length;
  if (!refilled) {
    // 放回的牌都在牌库顶：按从顶往下的顺序列出（同名牌取靠上的那张）
    const counts = new Map<CardID, number>();
    for (const c of addedCards(before.deck.cards, after.deck.cards)) {
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const toDeck: CardID[] = [];
    for (const c of after.deck.cards) {
      const n = counts.get(c) ?? 0;
      if (n === 0) continue;
      counts.set(c, n - 1);
      toDeck.push(c);
    }
    for (const id of order) {
      if (toDeck.length === 0) break;
      const left = leftHand.get(id) ?? [];
      const cards: CardID[] = [];
      for (const card of [...toDeck]) {
        const at = left.indexOf(card);
        if (at < 0) continue;
        left.splice(at, 1);
        toDeck.splice(toDeck.indexOf(card), 1);
        cards.push(card);
      }
      if (cards.length === 0) continue;
      events.push({
        kind: 'cards_returned',
        actor: mover,
        data: { player: id, count: cards.length },
        secret: { to: [id], data: { cards } },
      });
    }
  }

  // cards_transferred：一名玩家手里多出来的牌（不是从牌库抽的）恰是另一名玩家手里离开的牌，
  // 视为交给了他。张数公开，是哪几张只给交出与收到的两个人（与手牌的可见范围一致）
  const transfers = new Map<string, { from: string; to: string; cards: CardID[] }>();
  for (const to of order) {
    const was = before.players[to];
    const now = after.players[to];
    if (!was || !now) continue;
    const gained = addedCards(was.hand, now.hand);
    for (const card of drawnBy.get(to) ?? []) {
      const at = gained.indexOf(card);
      if (at >= 0) gained.splice(at, 1);
    }
    for (const card of gained) {
      const from = order.find((id) => id !== to && (leftHand.get(id) ?? []).includes(card));
      if (from === undefined) continue;
      const left = leftHand.get(from)!;
      left.splice(left.indexOf(card), 1);
      const key = `${from}>${to}`;
      const entry = transfers.get(key) ?? { from, to, cards: [] };
      entry.cards.push(card);
      transfers.set(key, entry);
    }
  }
  for (const { from, to, cards } of transfers.values()) {
    events.push({
      kind: 'cards_transferred',
      actor: mover,
      data: { from, to, count: cards.length },
      secret: { to: [from, to], data: { cards } },
    });
  }

  // dice_rolled：掷骰闸门掷完（lastDiceRoll 换了一次），点数公开
  const dice = after.lastDiceRoll;
  if (dice && dice.id !== before.lastDiceRoll?.id) {
    events.push({
      kind: 'dice_rolled',
      actor: mover,
      data: {
        id: dice.id,
        purpose: dice.purpose,
        by: dice.by,
        target: dice.target,
        rolls: dice.rolls.map((r) => ({ player: r.player, dice: r.dice.slice() })),
      },
    });
  }

  // player_moved / player_died / player_revived
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (was && now && was.currentLayer !== now.currentLayer) {
      events.push({
        kind: 'player_moved',
        actor: mover,
        data: { player: id, from: was.currentLayer, to: now.currentLayer },
      });
    }
  }
  // 击杀者：只有被击杀才有（击杀结算会让凶手的击杀计数 +1），凶手不一定是这一步的发起者
  // （例如被 SHOOT 者放弃响应后结算）；梦魇、世界观、密道传送、港口海啸、殉道者自尽等
  // 非击杀进入迷失层没有凶手，cause 为 null
  const killerThisStep =
    order.find(
      (id) => (after.players[id]?.shootCount ?? 0) > (before.players[id]?.shootCount ?? 0),
    ) ?? null;
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (was && now && was.isAlive && !now.isAlive) {
      events.push({
        kind: 'player_died',
        actor: mover,
        data: {
          player: id,
          layer: was.currentLayer,
          cause: killerThisStep !== id ? killerThisStep : null,
        },
      });
    }
  }
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (was && now && !was.isAlive && now.isAlive) {
      events.push({
        kind: 'player_revived',
        actor: mover,
        data: { player: id, layer: now.currentLayer },
      });
    }
  }

  // heart_lock_changed
  for (const layer of layerKeys(after)) {
    const was = before.layers[layer];
    const now = after.layers[layer];
    if (was && now && was.heartLockValue !== now.heartLockValue) {
      events.push({
        kind: 'heart_lock_changed',
        actor: mover,
        data: { layer, from: was.heartLockValue, to: now.heartLockValue },
      });
    }
  }

  // unlock_resolved：待解封由有到无，心锁下降即成功
  if (before.pendingUnlock && !after.pendingUnlock) {
    const { playerID, layer } = before.pendingUnlock;
    const lockBefore = before.layers[layer]?.heartLockValue ?? 0;
    const lockAfter = after.layers[layer]?.heartLockValue ?? 0;
    events.push({
      kind: 'unlock_resolved',
      actor: mover,
      data: { success: lockAfter < lockBefore, player: playerID, layer },
    });
  } else if (!before.pendingUnlock && !after.pendingUnlock) {
    // 没有可响应者时打出解封不开窗口，同一步里直接结算，待解封不会留在前后状态里；
    // 解封计数只在解封成功时增加，据此识别（解封者没有换层，层取结算前所在层）
    for (const id of order) {
      const was = before.players[id];
      const now = after.players[id];
      if (!was || !now || now.unlockCount <= was.unlockCount) continue;
      events.push({
        kind: 'unlock_resolved',
        actor: mover,
        data: { success: true, player: id, layer: was.currentLayer },
      });
    }
  }

  // vault_opened
  for (let i = 0; i < after.vaults.length; i++) {
    const was = before.vaults[i];
    const now = after.vaults[i]!;
    if (was && !was.isOpened && now.isOpened) {
      events.push({
        kind: 'vault_opened',
        actor: mover,
        data: { vault: now.id, layer: now.layer, content: now.contentType, openedBy: now.openedBy },
      });
    }
  }

  // bribe_dealt：离开池子；成败只给持有者
  for (let i = 0; i < after.bribePool.length; i++) {
    const was = before.bribePool[i];
    const now = after.bribePool[i]!;
    if (was && was.status === 'inPool' && now.status !== 'inPool') {
      events.push({
        kind: 'bribe_dealt',
        actor: mover,
        data: { bribe: now.id, to: now.heldBy },
        secret: { to: now.heldBy === null ? [] : [now.heldBy], data: { kind: now.kind } },
      });
    }
  }

  // 梦主选择「翻开并发动」金库层的梦魇：翻开与发动在同一步完成，状态里看不到翻开的中间态，
  // 这里按等待状态与参数补上公开的翻开事件
  const activatedLayer =
    request.move === 'masterVaultDecision' &&
    request.args[0] === 'nightmare' &&
    before.pendingVaultDecision !== null &&
    after.pendingVaultDecision === null
      ? before.pendingVaultDecision.layer
      : null;

  // nightmare_revealed
  for (const layer of layerKeys(after)) {
    const was = before.layers[layer];
    const now = after.layers[layer];
    const activatedHere =
      layer === activatedLayer && !!was?.nightmareId && !was.nightmareRevealed && !now?.nightmareId;
    if (was && now && ((!was.nightmareRevealed && now.nightmareRevealed) || activatedHere)) {
      events.push({
        kind: 'nightmare_revealed',
        actor: mover,
        data: { layer, nightmare: was.nightmareId ?? now.nightmareId },
      });
    }
  }

  // nightmare_discarded：已用梦魇增加。没翻开过的，是哪张只给梦主
  for (const id of addedCards(before.usedNightmareIds, after.usedNightmareIds)) {
    const layer = layerKeys(before).find((l) => before.layers[l]!.nightmareId === id) ?? null;
    const wasRevealed =
      layer !== null && (before.layers[layer]!.nightmareRevealed || layer === activatedLayer);
    const nowRevealed = layer !== null && (after.layers[layer]?.nightmareRevealed ?? false);
    const ev: DescribedEvent = { kind: 'nightmare_discarded', actor: mover, data: { layer } };
    if (!wasRevealed && !nowRevealed) {
      ev.secret = { to: [after.dreamMasterID], data: { nightmare: id } };
    }
    events.push(ev);
  }

  // character_revealed
  for (const id of order) {
    const was = before.players[id];
    const now = after.players[id];
    if (was && now && !was.isRevealed && now.isRevealed) {
      events.push({
        kind: 'character_revealed',
        actor: mover,
        data: { player: id, character: now.characterId },
      });
    }
  }

  // awaiting_changed：是否变化按完整内容（含行动者）比较；公开的那份里，行动者在视图中被遮蔽的条目不带行动者
  const awaitingOf = (G: SetupState) =>
    listAwaiting(G).map((a) => ({
      field: a.field,
      actors: [...a.actors],
      moves: [...a.moves],
      blocking: a.blocking,
    }));
  const awaitingBefore = awaitingOf(before);
  const awaitingAfter = awaitingOf(after);
  if (JSON.stringify(awaitingBefore) !== JSON.stringify(awaitingAfter)) {
    const hidden = awaitingAfter.filter((a) => MASKED_ACTOR_FIELDS.has(a.field));
    const ev: DescribedEvent = {
      kind: 'awaiting_changed',
      actor: null,
      data: {
        awaiting: awaitingAfter.map((a) =>
          MASKED_ACTOR_FIELDS.has(a.field) ? { ...a, actors: [] } : a,
        ),
      },
    };
    if (hidden.length > 0) {
      ev.secret = {
        to: [...new Set(hidden.flatMap((a) => a.actors))],
        data: { actors: Object.fromEntries(hidden.map((a) => [a.field, a.actors])) },
      };
    }
    events.push(ev);
  }

  // game_over
  if (ctxBefore.gameover === undefined && ctxAfter.gameover !== undefined) {
    const outcome = matchOutcome(ctxAfter.gameover, after);
    events.push({
      kind: 'game_over',
      actor: null,
      data: { winner: outcome.winner, reason: outcome.reason },
    });
  }

  return events;
}
