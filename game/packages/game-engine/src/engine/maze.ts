// docs/manual/05-dream-thieves.md 筑梦师·迷宫：保护目标、停用技能与限制本人出牌分别判定。
// 梦魇牌及常规回合流程（抽牌、弃牌、应答、结算）不经过行动牌目标守卫。
import { PLAY_MOVE_CARD_IDS } from './playCardKinds.js';
import type { SetupState } from '../setup.js';

export function isMazeTargetImmune(G: SetupState, targetID: string): boolean {
  return G.mazeState?.mazedPlayerID === targetID;
}

export function isMazeSkillDisabled(G: SetupState, actorID: string): boolean {
  return G.mazeState?.mazedPlayerID === actorID;
}

const allowedPlays = new Set([
  'playShoot',
  'playShootAssassin',
  'playShootDrill',
  'playShootBurst',
  'playShootDreamTransit',
  'playUnlock',
  'playPeek',
  'playPeekMaster',
  'playTelekinesis',
  'playTimeStorm',
  'playNightmareUnlock',
]);

const allowedCards = new Set([
  ...[...allowedPlays].flatMap((move) => PLAY_MOVE_CARD_IDS[move] ?? []),
  'action_death_decree_3',
  'action_death_decree_4',
  'action_death_decree_5',
]);

export function isMazeAllowedCard(card: string): boolean {
  return allowedCards.has(card);
}

export function isMazeSelfBlockedMove(G: SetupState, actorID: string, moveName: string): boolean {
  if (!isMazeSkillDisabled(G, actorID)) return false;
  if (moveName.startsWith('play')) return !allowedPlays.has(moveName);
  return moveName.startsWith('use') || moveName === 'dreamMasterMove';
}
