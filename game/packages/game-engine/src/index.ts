// @icgame/game-engine - 游戏引擎

// 导出游戏核心
export { InceptionCityGame } from './game.js';
export { WIN_REASONS, type WinReason } from './endCondition.js';
export {
  isMazeAllowedCard,
  isMazeSelfBlockedMove,
  isMazeSkillDisabled,
  isMazeTargetImmune,
} from './engine/maze.js';
export { SKILLS_NOT_IMPLEMENTED } from './engine/skillCoverage.js';
export { INVALID_MOVE } from './engine/invalidMove.js';
export type { SetupState } from './game.js';
export { createInitialState } from './setup.js';
export type { VaultDecisionChoice } from './setup.js';
export {
  drawCards,
  discardCard,
  discardToLimit,
  beginTurn,
  endTurn,
  setTurnPhase,
  movePlayerToLayer,
  recordCardPlayed,
  FORTRESS_COLDNESS_CHANCES_KEY,
  HEART_LOCK_REDUCED_BY_SKILL_KEY,
  MASTER_FREE_MOVE_KEY,
} from './stateOps.js';
export * from './config.js';
export {
  getHandLimit,
  getDrawTimeoutMs,
  hasAvailableDrawSkill,
  getDiscardRequired,
  needsPlutoHellRoll,
  getTurnDrawCount,
  getEffectiveMaxUnlockPerTurn,
} from './engine/limits.js';
export type { ShootOutcome } from './dice.js';
export { migrateGameState, getSchemaVersion, CURRENT_SCHEMA_VERSION } from './migrations.js';

// 请求校验：move 名单由 move 表派生 · 请求形状 · 幂等与限流
export {
  knownMoves,
  isKnownMove,
  validateRequestShape,
  validateRate,
  MAX_ARGS,
  MAX_REQUEST_BYTES,
} from './engine/validator.js';
export type {
  ValidatedRequest,
  RequestShapeCode,
  RequestShapeResult,
  RateCode,
  RateResult,
  RateContext,
  RateGuard,
} from './engine/validator.js';

// 健壮性 · 死亡/迷失层
export {
  LOST_LAYER,
  canAct,
  sendToLimbo,
  killPlayer,
  KILL_HANDOVER_COUNT,
  getAlivePlayers,
  getAliveInLayer,
} from './engine/death.js';

// 双面角色
export {
  getCharacterFace,
  getBaseCharacterId,
  isCharacterFace,
  getDualFacedConfig,
  flipCharacter,
} from './engine/abilities/dual-faced.js';
export type { CharacterFace } from './engine/abilities/dual-faced.js';

// 规则不变量
export { checkInvariants, assertInvariants } from './invariants.js';
export type { InvariantViolation } from './invariants.js';

// 角色技能执行器（MVP 2+2）
export {
  canUseSkill,
  markSkillUsed,
  applyPointmanAssault,
  pointmanCheckDrawnCards,
  applyInterpreterForeshadow,
  applyFortressDiceModifier,
  fortressColdnessChancesLeft,
  applyChessTranspose,
  applyChessWorldViewPeek,
  applyTouristAssist,
  canUseTouristAssist,
  applyLeoKingdom,
  isCapricornusRhythmActive,
  applyChemistRefine,
  applyLordOfWarBlackMarket,
  applyPaprikSalvation,
  applySudgerVerdict,
  applyScorpiusPoison,
  applyTaurusHorn,
  libraValidateSplit,
  libraResolvePick,
  POINTMAN_SKILL_ID,
  INTERPRETER_SKILL_ID,
  FORTRESS_SKILL_ID,
  CHESS_SKILL_ID,
  TOURIST_SKILL_ID,
  LEO_SKILL_ID,
  CAPRICORNUS_SKILL_ID,
  CHEMIST_SKILL_ID,
  LORD_OF_WAR_SKILL_ID,
  PAPRIK_SKILL_ID,
  SUDGER_SKILL_ID,
  SCORPIUS_SKILL_ID,
  TAURUS_SKILL_ID,
  LIBRA_SKILL_ID,
  applyApolloWorship,
  applyMartyrSacrifice,
  applySoulSculptorCarve,
  applyHaleyImpact,
  applyAthenaAwe,
  applyAthenaWitPick,
  athenaWitUsedInTurn,
  ATHENA_WIT_TURN_KEY,
  checkAthenaAweCondition,
  isVirgoPerfectTriggered,
  isShootClassCard,
  APOLLO_WORSHIP_SKILL_ID,
  APOLLO_CORONA_SKILL_ID,
  hasEffectiveMasterSkill,
  MARTYR_SKILL_ID,
  SOUL_SCULPTOR_SKILL_ID,
  HALEY_SKILL_ID,
  ATHENA_AWE_SKILL_ID,
  ATHENA_WIT_SKILL_ID,
  VIRGO_SKILL_ID,
  ARCHITECT_SKILL_ID,
  applyShadeFollow,
  applyHlninoFlow,
  applyExtractorBounty,
  applyForgerExchange,
  isTerroristCrossLayerActive,
  jokerDrawCount,
  startBlackHoleLevy,
  applyBlackHoleLevyGive,
  startDarwinEvolution,
  applyDarwinReturn,
  DARWIN_SKILL_ID,
  blackHoleLevyGivers,
  applyBlackSwanTour,
  applyMercuryRouteExtraFailBribe,
  applyMercuryReverse,
  MERCURY_REVERSE_SKILL_ID,
  applySpaceQueenObserve,
  applySpaceQueenStashTop,
  SHADE_SKILL_ID,
  HLNINO_SKILL_ID,
  EXTRACTOR_SKILL_ID,
  FORGER_SKILL_ID,
  TERRORIST_SKILL_ID,
  JOKER_SKILL_ID,
  BLACK_HOLE_LEVY_SKILL_ID,
  BLACK_HOLE_ABSORB_SKILL_ID,
  applyBlackHoleAbsorb,
  applyImperialCityWorldShoot,
  applyRevive,
  isSecretPassageWorldActive,
  REVIVED_SELF_THIS_TURN_KEY,
  applyVenusMirrorWorld,
  VENUS_MIRROR_WORLD_SKILL_ID,
  BLACK_SWAN_SKILL_ID,
  SPACE_QUEEN_OBSERVE_SKILL_ID,
  SPACE_QUEEN_TOP_SKILL_ID,
  findMasterID,
  applyDiscardHiddenNightmare,
} from './engine/skills.js';

// 测试 fixtures
export {
  createTestState,
  makePlayer,
  makeLayer,
  makeDefaultLayers,
  makeDefaultVaults,
  cloneState,
  withBribes,
  withHand,
} from './testing/fixtures.js';
export {
  scenarioStartOfGame3p,
  scenarioMidGameThiefAtL3,
  scenarioThiefNearWin,
  scenarioMasterWin,
  scenarioEmptyState,
} from './testing/scenarios.js';

// 对局运行器
export {
  createMatch,
  applyMove,
  matchFromSnapshot,
  assertSupportedGame,
  viewMatch,
  eventsFor,
  replayMatch,
} from './runner/matchRunner.js';
export type {
  GameDef,
  PhaseDef,
  TurnDef,
  MoveDef,
  MoveArgs,
  HookArgs,
  MatchState,
  RunnerCtx,
  RandomSource,
  MoveRequest,
  MoveOutcome,
  RejectReason,
  ApplyMoveOptions,
  CreateMatchOptions,
  MatchViewState,
  MatchEvent,
  MatchRecord,
} from './runner/matchRunner.js';

// 行动权：此刻在等谁、等什么（服务端据此决定计时与提示）
export { listAwaiting, RESTRICTED_MOVES } from './engine/actionRights.js';
export { PLAY_MOVE_CARD_IDS, isCardForPlayMove } from './engine/playCardKinds.js';
export type { Awaiting } from './engine/actionRights.js';

// 白名单式对局视图：服务端发给每个观察者的状态
export { viewFor, FIELD_DISPOSITION } from './engine/matchView.js';
export { matchOutcome } from './engine/outcome.js';
export type { MatchOutcome } from './engine/outcome.js';

// 对局事件：对比一步前后的状态推导领域事件
export { describeMatchEvents } from './engine/matchEvents.js';
export type {
  MatchView,
  MatchViewOptions,
  Viewer,
  PlayerView,
  LayerView,
  VaultView,
  BribeView,
  DeckView,
  ResponseWindowView,
  PendingVaultDecisionView,
  PendingDiceRollView,
} from './engine/matchView.js';
export type {
  DicePurpose,
  DiceRuleContext,
  LastDiceRoll,
  DiceRollRecord,
} from './moves/diceGate.js';
export { RED_DICE_FACES, resolveShootCustom } from './dice.js';

// 联机对局消息协议
export { MATCH_PROTOCOL_VERSION, parseClientMatchMessage } from './net/matchProtocol.js';
export type {
  ClientMatchMessage,
  ServerMatchMessage,
  SeatInfo,
  SeatTakeoverReason,
  MatchSnapshotForViewer,
  MoveRejectCode,
} from './net/matchProtocol.js';
