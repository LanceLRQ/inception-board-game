// 当前状态下应当自动执行的下一步（面向对局运行器状态的纯函数）
//
// 把「待结算事项该由谁、用哪个 move 收尾」与「Bot 回合怎么出牌」统一成一个判定：
// 调用方（本地对局 Worker、全 Bot 对局回归）循环调用它，再交给运行器执行即可。

import { InceptionCityGame, viewFor, type MatchView } from '@icgame/game-engine';
import type { SetupState } from '@icgame/game-engine/setup';
import { applyMove, type GameDef, type MatchState } from '@icgame/game-engine/runner';
import {
  MAX_PLAYS_PER_TURN,
  cheapestCards,
  planActionPlays,
  planResponses,
} from './actionPolicy.js';
import { vaultDecisionPlan } from './vaultPolicy.js';
import { legalMovesFor } from './moveTables.js';
import { defaultArgsFor, pickBotMove } from './botMoves.js';

export interface AutoAction {
  /** 以谁的名义发起 */
  playerID: string;
  move: string;
  args: unknown[];
  /** 给日志看的简短说明 */
  why: string;
}

const game: GameDef<SetupState> = InceptionCityGame;

export interface AutoActionOptions {
  /** 由真人操作的玩家；轮到他们决定时返回 null */
  humanPlayerIDs: readonly string[];
  /**
   * 按 Bot 策略行动的座位：自己回合出牌、梦主决策与角色应答；
   * 缺省不列任何座位（行动阶段只结束出牌，应答一律放弃 / 放过）。
   * 只应列真正的 Bot 座位：超时代发、挂机托管的真人座位不要列入。
   */
  policySeatIDs?: readonly string[];
  /** 一个 Bot 一回合最多打出的行动牌张数，缺省 MAX_PLAYS_PER_TURN */
  maxPlaysPerTurn?: number;
}

/**
 * 按策略给出的候选顺序，用运行器试跑，取第一个被接受的。
 * 试跑只用「接受 / 拒绝」一位信息，不看试跑后的状态；没有候选或都被拒绝返回 null。
 */
function firstAccepted(
  state: MatchState<SetupState>,
  botID: string,
  plans: readonly { move: string; args: unknown[]; why: string }[],
  label: string,
): AutoAction | null {
  for (const plan of plans) {
    const outcome = applyMove(game, state, { playerID: botID, move: plan.move, args: plan.args });
    if (outcome.ok) {
      return {
        playerID: botID,
        move: plan.move,
        args: plan.args,
        why: `Bot ${botID} ${label} · ${plan.why}`,
      };
    }
  }
  return null;
}

/** 出牌阶段的 Bot 出牌，受每回合张数上限约束 */
function pickPlay(
  state: MatchState<SetupState>,
  botID: string,
  maxPlays: number,
): AutoAction | null {
  const { G } = state;
  const view = viewFor(G, botID, { gameOver: false });
  if (view.playedCardsThisTurn.length >= maxPlays) return null;
  return firstAccepted(state, botID, planActionPlays(view, botID), '出牌');
}

/** 当前状态下应当自动执行的下一步；该等真人、对局已结束、或无事可做时返回 null */
export function nextAutoAction(
  state: MatchState<SetupState>,
  options: AutoActionOptions,
): AutoAction | null {
  const { G, ctx } = state;
  const isHuman = (id: string): boolean => options.humanPlayerIDs.includes(id);
  const owner = ctx.currentPlayer;
  const seatView = (id: string) => viewFor(G, id, { gameOver: false });
  const policyResponse = (id: string) =>
    options.policySeatIDs?.includes(id)
      ? firstAccepted(state, id, planResponses(seatView(id), id), '应答')
      : null;

  // 对局已结束
  if (ctx.gameover !== undefined) return null;

  // 布置阶段：由回合主人完成布置
  if (ctx.phase === 'setup') {
    return { playerID: owner, move: 'completeSetup', args: [], why: '完成布置，进入对局' };
  }

  // 掷骰闸门：点名还没掷的人里，Bot 座位以本人的名义掷，不限先后；名单里只剩真人时等他们自己点
  const dice = G.pendingDiceRoll;
  if (dice) {
    const roller = dice.rollers.find((id) => !dice.rolled.includes(id) && !isHuman(id));
    if (roller === undefined) return null;
    return { playerID: roller, move: 'rollDice', args: [], why: `${roller} 掷骰` };
  }

  // 土星·律令：应答者可以是土星梦主或阿波罗。原解封窗口须等律令结算后再处理。
  const decree = G.pendingSaturnDecree;
  if (decree) {
    if (isHuman(decree.masterID)) return null;
    return (
      policyResponse(decree.masterID) ?? {
        playerID: decree.masterID,
        move: 'respondSaturnDecree',
        args: [null],
        why: `${decree.masterID} 不发动律令`,
      }
    );
  }

  // 解封的所有响应者可同时行动。首位真人思考期间，后面的策略 Bot 也能在共享截止前响应。
  const window = G.pendingResponseWindow;
  if (window) {
    const waiting = window.responders.filter((id) => !window.responded.includes(id));
    let next = waiting[0];
    if (next !== undefined && isHuman(next)) {
      next = waiting.find((id) => !isHuman(id) && options.policySeatIDs?.includes(id));
    }
    if (next === undefined) return null;
    return (
      policyResponse(next) ?? {
        playerID: next,
        move: 'passResponse',
        args: [],
        why: `响应者 ${next} 放弃响应`,
      }
    );
  }

  const gravity = G.pendingGravity;
  if (gravity) {
    const picker = gravity.pickOrder[gravity.pickCursor % gravity.pickOrder.length]!;
    if (isHuman(picker)) return null;
    return {
      playerID: picker,
      move: 'resolveGravityPick',
      args: defaultArgsFor('resolveGravityPick', G, picker),
      why: '万有引力挑牌',
    };
  }
  if (G.pendingNightmareUnlock) {
    const { playerID } = G.pendingNightmareUnlock;
    if (isHuman(playerID)) return null;
    return { playerID, move: 'respondNightmareUnlock', args: ['discard'], why: '弃掉翻开的梦魇' };
  }
  if (G.pendingNightmareParams) {
    if (isHuman(G.dreamMasterID)) return null;
    const { layer, nightmareId } = seatView(G.dreamMasterID).pendingNightmareParams!;
    const params =
      nightmareId === 'nightmare_echo'
        ? { targetLayer: layer, action: 'add' }
        : { bribedTargets: [] };
    return {
      playerID: G.dreamMasterID,
      move: 'resolveNightmareParams',
      args: [params],
      why: '梦主决定梦魇效果',
    };
  }
  if (G.pendingChessTranspose) {
    const { layer } = G.pendingChessTranspose;
    const chooser = G.pendingChessTranspose.chooserID ?? G.dreamMasterID;
    if (isHuman(chooser)) return null;
    const view = seatView(chooser);
    const masterSide = view.players[chooser]?.faction === 'master';
    const visibleContent = (vault: MatchView['vaults'][number]) =>
      vault.contentType ?? view.knownVaults[vault.layer];
    const vault = view.vaults.find((v) => v.layer === layer);
    const preferred = masterSide ? 'coin' : 'secret';
    const replacement = view.vaults.find(
      (v) => v.layer !== layer && !v.isOpened && visibleContent(v) === preferred,
    );
    const args =
      vault && visibleContent(vault) !== preferred && replacement ? [layer, replacement.layer] : [];
    return {
      playerID: chooser,
      move: 'respondChessTranspose',
      args,
      why: args.length ? '易位换入已知金库' : '跳过易位',
    };
  }
  if (G.pendingKillHandover) {
    const { victimID, count } = G.pendingKillHandover;
    if (isHuman(victimID)) return null;
    const cards = cheapestCards(seatView(victimID).players[victimID]!.hand!, count)!;
    return {
      playerID: victimID,
      move: 'respondKillHandover',
      args: [cards],
      why: '交出价值最低的手牌',
    };
  }
  const skill = G.pendingShootSkillChoice;
  if (skill) {
    if (isHuman(skill.shooterID)) return null;
    const view = seatView(skill.shooterID);
    const shot = view.pendingShootSkillChoice!;
    const faces = shot.deathFaces!;
    const handRoll = Math.max(1, Math.min(6, view.players[shot.targetPlayerID]!.handCount));
    // 毒针掷前决定：两骰差值为 1 的概率高于普通 SHOOT，6 则绝不可能。
    const activate =
      shot.kind === 'taurus' ||
      (shot.kind === 'scorpius'
        ? faces.includes(1)
        : !faces.includes(shot.roll!) && faces.includes(handRoll));
    return {
      playerID: skill.shooterID,
      move: 'respondShootSkillChoice',
      args: [activate],
      why: activate ? '发动射击技能' : '保留原判定',
    };
  }

  // 梦境窥视：梦主决定是否派贿赂牌，Bot 梦主一律不派，避免白白消耗贿赂池
  if (G.pendingPeekDecision) {
    if (isHuman(G.dreamMasterID)) return null;
    return {
      playerID: G.dreamMasterID,
      move: 'masterPeekBribeDecision',
      args: [false],
      why: `梦主 ${G.dreamMasterID} 不派贿赂牌`,
    };
  }

  // 真人代发沿用派贿赂或弃掉的默认动作；策略梦主可以选择发动有利的梦魇。
  if (G.pendingVaultDecision) {
    const master = G.dreamMasterID;
    if (isHuman(master)) return null;
    const view = seatView(master);
    if (options.policySeatIDs?.includes(master)) {
      return firstAccepted(state, master, vaultDecisionPlan(view), '金库决策');
    }
    const canDeal =
      view.pendingVaultDecision!.openerID !== master &&
      view.bribePool.some((b) => b.status === 'inPool');
    return {
      playerID: master,
      move: 'masterVaultDecision',
      args: [canDeal ? 'bribe' : 'discard'],
      why: canDeal ? '派贿赂牌' : '弃掉梦魇',
    };
  }

  // 梦境窥视：看牌者确认
  if (G.peekReveal) {
    const { peekerID } = G.peekReveal;
    if (isHuman(peekerID)) return null;
    return { playerID: peekerID, move: 'peekerAcknowledge', args: [], why: `${peekerID} 确认看牌` };
  }

  // 天秤：分牌由被要求分牌的目标发，挑牌由发动者发；轮到真人就等他操作，Bot 以本人的名义代答。
  const libra = G.pendingLibra;
  if (libra) {
    if (!libra.split) {
      if (isHuman(libra.targetPlayerID)) return null;
      return {
        playerID: libra.targetPlayerID,
        move: 'resolveLibraSplit',
        args: defaultArgsFor('resolveLibraSplit', G, libra.targetPlayerID),
        why: `代 ${libra.targetPlayerID} 分牌`,
      };
    }
    if (isHuman(libra.bonderPlayerID)) return null;
    return {
      playerID: libra.bonderPlayerID,
      move: 'resolveLibraPick',
      args: defaultArgsFor('resolveLibraPick', G, libra.bonderPlayerID),
      why: `代 ${libra.bonderPlayerID} 挑牌`,
    };
  }

  // SHOOT 响应由被射击的目标决定。
  const shoot = G.pendingShootResponse;
  if (shoot) {
    const target = shoot.targetPlayerID;
    if (isHuman(target)) return null;
    const action = policyResponse(target);
    if (action) return action;
    if (seatView(target).pendingShootResponse!.responseType === 'terrorist') {
      return {
        playerID: target,
        move: 'respondTerroristAccept',
        args: [],
        why: `${target} 接受恐怖分子惩罚`,
      };
    }
    return { playerID: target, move: 'respondShootPass', args: [], why: `${target} 放弃闪避` };
  }

  // 处女·完美：本人选效果。
  const virgo = G.pendingVirgoChoice;
  if (virgo) {
    if (isHuman(virgo.virgoID)) return null;
    return (
      policyResponse(virgo.virgoID) ?? {
        playerID: virgo.virgoID,
        move: 'respondVirgoPerfect',
        args: ['skip'],
        why: `${virgo.virgoID} 不发动完美`,
      }
    );
  }

  // 黑洞·吞噬：名单里的每个人各自交 1 张牌，不限先后。Bot 座位以本人的名义代交，
  // 真人座位等他们自己选；名单里只剩真人时整体等待。
  const levy = G.pendingBlackHoleLevy;
  if (levy) {
    const giver = levy.waiting.find((id) => !isHuman(id));
    if (giver === undefined) return null;
    return {
      playerID: giver,
      move: 'respondBlackHoleLevy',
      args: defaultArgsFor('respondBlackHoleLevy', G, giver),
      why: `代 ${giver} 向黑洞交牌`,
    };
  }

  // 达尔文·淘汰：从抽牌后的手牌里选 2 张放回牌库顶；达尔文是真人就等他选。
  const darwin = G.pendingDarwinReturn;
  if (darwin) {
    if (isHuman(darwin.playerID)) return null;
    return {
      playerID: darwin.playerID,
      move: 'respondDarwinReturn',
      args: defaultArgsFor('respondDarwinReturn', G, darwin.playerID),
      why: `代 ${darwin.playerID} 选牌放回牌库顶`,
    };
  }

  // 雅典娜·急智：本人挑弃牌堆中的牌。
  const wit = G.pendingAthenaWit;
  if (wit) {
    if (isHuman(wit.athenaID)) return null;
    return (
      policyResponse(wit.athenaID) ?? {
        playerID: wit.athenaID,
        move: 'respondAthenaWit',
        args: [null],
        why: `${wit.athenaID} 放弃急智`,
      }
    );
  }

  // 回合主人是真人：等他操作
  if (isHuman(owner)) return null;

  // Bot 的回合
  const legal = legalMovesFor(ctx.phase, G.turnPhase);
  const move = pickBotMove(G, owner, legal);
  if (move === null) return null;
  // 出牌阶段：没有待结算的挑选要处理时（pickBotMove 落到 endActionPhase），按策略试着出牌
  if (
    move === 'endActionPhase' &&
    G.turnPhase === 'action' &&
    options.policySeatIDs?.includes(owner)
  ) {
    const play = pickPlay(state, owner, options.maxPlaysPerTurn ?? MAX_PLAYS_PER_TURN);
    if (play !== null) return play;
  }
  return {
    playerID: owner,
    move,
    args: defaultArgsFor(move, G, owner),
    why: `Bot ${owner} 回合 · ${G.turnPhase}`,
  };
}
