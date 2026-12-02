import { MATCH_MAX_PLAYERS, MATCH_MIN_PLAYERS } from '@icgame/shared';
import type { SetupState } from '@icgame/game-engine';

export const PLAYER_COUNT_OPTIONS = Array.from(
  { length: MATCH_MAX_PLAYERS - MATCH_MIN_PLAYERS + 1 },
  (_, i) => MATCH_MIN_PLAYERS + i,
);

export type MatchRuleSelection = Pick<SetupState, 'exCardsEnabled' | 'expansionEnabled'>;

export const DEFAULT_MATCH_RULES: MatchRuleSelection = {
  exCardsEnabled: false,
  expansionEnabled: false,
};
