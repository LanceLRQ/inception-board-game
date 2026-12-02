import type { SetupState } from '../../setup.js';
import { isMazeSkillDisabled } from '../maze.js';

export const APOLLO_CORONA_SKILL_ID = 'thief_apollo.skill_1';

/** 日冕只在存活的阿波罗自己的回合借用梦主技能。见 docs/manual/05-dream-thieves.md:13-16。 */
export function hasEffectiveMasterSkill(
  state: SetupState,
  playerID: string,
  masterCharacterId: string,
): boolean {
  const master = state.players[state.dreamMasterID];
  if (master?.characterId !== masterCharacterId || isMazeSkillDisabled(state, playerID))
    return false;
  // 梦主本人的存活条件由技能决定，例如黑洞·倒流在梦主死亡时仍生效。
  if (playerID === state.dreamMasterID) return true;
  const player = state.players[playerID];
  return (
    playerID === state.currentPlayerID && player?.characterId === 'thief_apollo' && player.isAlive
  );
}
