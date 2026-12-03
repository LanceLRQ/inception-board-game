import { eventsFor, type MatchEvent } from '@icgame/game-engine';
import type { TFunction } from 'i18next';
import type { EventBatch } from '../../../match/eventFeed';
import { getCardName } from '../../../lib/cards';
import { ACTIVE_SKILL_DESCRIPTORS } from '../../../lib/activeSkills';
import { cuesFromEvents, type DiceRow } from '../fx/cues';

/** 补读与实时推送按步骤合并，历史里永远不保留 secret。 */
export function mergePublicHistory(
  current: readonly EventBatch[],
  incoming: readonly EventBatch[],
): EventBatch[] {
  const steps = new Map<number, EventBatch>();
  for (const batch of [...current, ...incoming]) {
    steps.set(batch.stateID, { stateID: batch.stateID, events: eventsFor(batch.events, null) });
  }
  return [...steps.values()].sort((a, b) => a.stateID - b.stateID);
}

interface HistoryTurn {
  start: MatchEvent | null;
  phases: MatchEvent[];
  events: MatchEvent[];
}

/** 输入按发生顺序排列。用公开回合标记归组；缺少标记的旧记录保留在同一组。 */
export function groupPublicHistory(events: readonly MatchEvent[]): HistoryTurn[] {
  let turn: HistoryTurn = { start: null, phases: [], events: [] };
  const turns = [turn];
  for (const event of events) {
    if (event.kind === 'turn_started' && typeof event.data.turn === 'number') {
      if (turn.start?.data.turn === event.data.turn) continue;
      turn = { start: event, phases: [], events: [] };
      turns.push(turn);
    } else if (event.kind === 'phase_changed') {
      turn.phases.push(event);
    } else {
      turn.events.push(event);
    }
  }
  return turns
    .filter(({ start, phases, events }) => start || phases.length || events.length)
    .reverse()
    .map((turn) => ({ ...turn, events: turn.events.reverse() }));
}

export interface HistoryEntry {
  text: string;
  cards: string[];
  dice: readonly DiceRow[];
}

/** 只解释公开的 data，私密参数、抽到的牌和贿赂结果不参与文案。 */
export function describeHistoryEvent(
  event: MatchEvent,
  nameOf: (id: string) => string,
  t: TFunction,
): HistoryEntry {
  const d = event.data;
  const name = (id: unknown) => (typeof id === 'string' ? nameOf(id) : t('board.history.system'));
  const who = name(event.actor);
  const card = (id: unknown) =>
    typeof id === 'string' ? getCardName(id) : t('board.history.card');
  const cards = Array.isArray(d.cards)
    ? d.cards.filter((id): id is string => typeof id === 'string')
    : [];
  const separator = t('board.tower.nameSeparator');
  const layer = (n: unknown) =>
    n === 0 ? t('board.layerName.0') : t('board.tower.layerNumber', { layer: n });
  const count = typeof d.count === 'number' ? d.count : 0;
  let text: string;
  let shownCards: string[] = [];
  let dice: readonly DiceRow[] = [];
  switch (event.kind) {
    case 'move': {
      const move = typeof d.move === 'string' ? d.move : '';
      const skill = ACTIVE_SKILL_DESCRIPTORS.find((entry) => entry.move === move);
      const fallback = skill
        ? t('board.history.events.useSkill', { skill: t(skill.nameKey) })
        : t(
            `board.history.moves.${move.startsWith('respond') ? 'respond' : move.startsWith('play') ? 'play' : 'other'}`,
          );
      text = t('board.history.events.move', {
        name: who,
        action: t(`board.history.moves.${move}`, { defaultValue: fallback }),
      });
      break;
    }
    case 'turn_started':
      text = t('board.history.turnStarted', { turn: d.turn, name: name(d.owner) });
      break;
    case 'phase_changed': {
      const phase = d.phase === 'end' ? 'turnEnd' : String(d.phase);
      text = t('board.history.events.phaseChanged', {
        phase: t(`localMatch.phase.${phase}`, { defaultValue: phase }),
      });
      break;
    }
    case 'cards_drawn':
      text = t('board.history.events.cardsDrawn', { name: name(d.player), count });
      break;
    case 'card_played':
      text = t('board.history.events.cardPlayed', { name: name(d.player), card: card(d.card) });
      shownCards = typeof d.card === 'string' ? [d.card] : [];
      break;
    case 'cards_discarded':
    case 'cards_removed': {
      const from = Array.isArray(d.from)
        ? (d.from as Array<{ player: string; count: number }>)
        : [];
      const owners = from
        .map((entry) =>
          t('board.history.events.cardOwner', {
            name: name(entry.player),
            count: entry.count,
          }),
        )
        .join(separator);
      const action = t(
        event.kind === 'cards_discarded'
          ? 'board.history.events.discard'
          : 'board.history.events.remove',
      );
      const label = owners ? t('board.history.events.cardOwners', { action, owners }) : action;
      text = cards.length ? `${label} · ${cards.map(getCardName).join(separator)}` : label;
      shownCards = cards;
      break;
    }
    case 'cards_returned':
      text = t('board.history.events.cardsReturned', { name: name(d.player), count });
      break;
    case 'cards_transferred':
      text = t('board.history.events.cardsTransferred', {
        from: name(d.from),
        to: name(d.to),
        count,
      });
      break;
    case 'vault_peeked':
      text = t('board.history.events.vaultPeeked', { name: name(d.player), layer: layer(d.layer) });
      break;
    case 'bribe_dealt':
      text = t('board.history.events.bribeDealt', { name: name(d.to) });
      break;
    case 'dice_rolled': {
      const cue = cuesFromEvents([event]).find((item) => item.kind === 'dice');
      if (cue?.kind === 'dice') dice = cue.rolls;
      text = `${t(`diceGate.purpose.${String(d.purpose)}`)}${d.by ? ` · ${name(d.by)}` : ''}${d.target ? ` → ${name(d.target)}` : ''}`;
      break;
    }
    case 'player_moved':
      text = t('board.history.events.playerMoved', {
        name: name(d.player),
        from: layer(d.from),
        to: layer(d.to),
      });
      break;
    case 'player_died':
      text = t('board.history.events.playerDied', {
        name: name(d.player),
        layer: layer(d.layer),
        cause: d.cause ? t('board.history.events.deathCause', { name: name(d.cause) }) : '',
      });
      break;
    case 'player_revived':
      text = t('board.history.events.playerRevived', {
        name: name(d.player),
        layer: layer(d.layer),
      });
      break;
    case 'heart_lock_changed':
      text = t('board.history.events.heartLockChanged', {
        layer: layer(d.layer),
        from: d.from,
        to: d.to,
      });
      break;
    case 'unlock_resolved':
      text = t(
        d.success ? 'board.history.events.unlockSucceeded' : 'board.history.events.unlockCanceled',
        {
          name: name(d.player),
          layer: layer(d.layer),
        },
      );
      break;
    case 'vault_opened':
      text = t('board.history.events.vaultOpened', {
        name: name(d.openedBy),
        layer: layer(d.layer),
        content: t(
          `board.tower.vaultContent.${d.content === 'secret' || d.content === 'coin' ? d.content : 'empty'}`,
        ),
      });
      shownCards =
        d.content === 'secret' ? ['vault_secret'] : d.content === 'coin' ? ['vault_gold'] : [];
      break;
    case 'nightmare_revealed':
      text = t('board.history.events.nightmareRevealed', {
        layer: layer(d.layer),
        card: card(d.nightmare),
      });
      shownCards = typeof d.nightmare === 'string' ? [d.nightmare] : [];
      break;
    case 'nightmare_discarded':
      text = t('board.history.events.nightmareDiscarded', { layer: layer(d.layer) });
      break;
    case 'character_revealed':
      text = t('board.history.events.characterRevealed', {
        name: name(d.player),
        card: card(d.character),
      });
      break;
    case 'awaiting_changed': {
      const awaiting = Array.isArray(d.awaiting) ? (d.awaiting as Array<{ actors: string[] }>) : [];
      const actors = [...new Set(awaiting.flatMap((entry) => entry.actors))];
      text =
        awaiting.length === 0
          ? t('board.history.events.responseDone')
          : t('board.history.events.awaiting', {
              names: actors.length
                ? actors.map(nameOf).join(separator)
                : t('board.history.players'),
            });
      break;
    }
    case 'game_over':
      text = t('board.history.events.gameOver', {
        faction: t(`desktop.reference.faction.${d.winner === 'master' ? 'master' : 'thief'}`),
        reason: t(`localMatch.winReason.${String(d.reason)}`),
      });
      break;
    default:
      text = t('board.history.events.actionDone', { name: who });
  }
  return { text, cards: shownCards, dice };
}
