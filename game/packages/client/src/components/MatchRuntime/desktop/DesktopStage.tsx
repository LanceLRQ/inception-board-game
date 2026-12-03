import { PlayerAvatar } from '../../PlayerIdentity/PlayerAvatar';
import { PlayerName } from '../../PlayerIdentity/PlayerName';
import { useMemo, type ReactNode } from 'react';
import { ArrowUpRight, Crown } from 'lucide-react';
import type { MatchController } from '../controllerTypes';
import type { BoardModel } from '../model/boardModel';
import type { StageState } from '../model/stageState';
import { buildSeatViews, currentWorldView } from '../model/seatModel';
import { markersBySeat } from '../seatMarkers';
import { awaitedSeatIDs } from '../awaitingNotice';
import { MatchOutcome } from '../shared/MatchOutcome';
import { MatchRecentActivity } from '../shared/MatchHistoryPanel';
import { TableBoard } from '../stages/table/TableBoard';
import { NoticeStack } from './NoticeStack';
import { SeatStatusBadges } from '../../SeatStatusBadges';
import { GameGuide } from '../../GameGuide';
import { useHandSelection } from '../shared/HandSelection';
import { useTranslation } from 'react-i18next';
import { cardTargetKind } from '../model/handDerive';
import { getCardImageUrl } from '../../../lib/cardImages';
import { ChatBubble } from '../shared/ChatBubble';
import { CardArt } from '../../CardArt';
import { getCardMeta, getCharacterSkillSummary } from '../../../lib/cards';
import { CARD_SUMMARIES } from '../../../lib/cardSummaries';

interface DesktopStageProps {
  readonly children: ReactNode;
  readonly onRestart?: () => void;
  readonly controller: MatchController;
  readonly state: StageState;
  readonly board: BoardModel;
  readonly onFocusLayer: (layer: number) => void;
}
export function DesktopStage({
  controller,
  state,
  board,
  onFocusLayer,
  children,
  onRestart,
}: DesktopStageProps) {
  const seats = useMemo(() => {
    const entries = buildSeatViews(
      state,
      controller.stage ? markersBySeat(controller.stage.seats) : undefined,
      controller.view ? awaitedSeatIDs(controller.view, state.viewerID) : [],
    );
    return entries.sort(
      (a, b) => state.playerOrder.indexOf(a.id) - state.playerOrder.indexOf(b.id),
    );
  }, [state, controller.stage, controller.view]);
  const masterSeat = seats.find((seat) => seat.isMaster);
  const world = currentWorldView(state);
  const { t } = useTranslation();
  const { previewItem } = useHandSelection();
  const card = previewItem ? getCardMeta(previewItem.card) : undefined;
  const target = previewItem ? cardTargetKind(previewItem.card, controller.playRole) : null;
  const { self } = controller;
  const characterId = self?.characterId;
  const character = characterId ? getCharacterSkillSummary(characterId) : null;
  const skills = character?.skills.length
    ? character.skills
    : character?.worldView
      ? [character.worldView]
      : [];
  return (
    <div className="tabletop-stage" data-testid="runtime-stage">
      <aside className="tabletop-players">
        <h2>
          同桌玩家 <small>{seats.length} 人</small>
        </h2>
        <div className="tabletop-player-list">
          {seats.map((seat) => (
            <div
              key={seat.id}
              className="tabletop-player"
              data-testid={`player-seat-${seat.id}`}
              data-master={seat.isMaster}
              data-self={seat.isViewer}
              data-current={seat.isCurrent}
              data-awaited={seat.isAwaited}
            >
              <PlayerAvatar
                name={seat.nickname}
                characterId={seat.characterId}
                highlighted={seat.isViewer || seat.isCurrent}
                current={seat.isCurrent}
                master={seat.isMaster}
                testId={`player-avatar-${seat.id}`}
                onOpenCard={controller.preview.open}
              />
              <div>
                <b>
                  <PlayerName name={seat.nickname} characterId={seat.characterId} />
                  {seat.isMaster && (
                    <span
                      className="tabletop-master-badge"
                      data-testid={`player-master-badge-${seat.id}`}
                    >
                      <Crown size={11} aria-hidden />
                      {t('desktop.seat.master')}
                    </span>
                  )}
                  {seat.isViewer && (
                    <span className="tabletop-self-badge">{t('desktop.seat.self')}</span>
                  )}
                </b>
                <p className="tabletop-player-status">
                  {seat.isCurrent && (
                    <span className="tabletop-turn-label">{t('desktop.seat.current')}</span>
                  )}
                  <span>{seat.isLost ? '迷失层' : `${seat.layer} 层`}</span>
                  <span>手牌 {seat.handCount}</span>
                  {seat.isAwaited && <span>应答中</span>}
                </p>
                <SeatStatusBadges markers={seat.markers} seatId={seat.id} size="sm" />
                <ChatBubble
                  entry={controller.chat.bubbles.get(seat.id)}
                  seatId={seat.id}
                  side="left"
                />
              </div>
            </div>
          ))}
        </div>
        <div className="tabletop-world">
          <div className="tabletop-world-heading">
            <span>{t('desktop.world.title')}</span>
            {masterSeat && (
              <span className="tabletop-world-master">
                {t('desktop.world.master', { name: masterSeat.nickname })}
              </span>
            )}
          </div>
          {world && (
            <div>
              <strong>{world.name}</strong>
              <p>{world.description}</p>
              <button type="button" onClick={() => controller.preview.open(world.id)}>
                查看梦主完整说明 ↗
              </button>
            </div>
          )}
        </div>
      </aside>
      <section className="tabletop-center" data-testid="center-stage">
        <div className="tabletop-heading">
          <h2>梦境</h2>
          <span>
            你在
            {board.viewerLayer === 0 ? '迷失层' : `第 ${board.viewerLayer} 层`}
          </span>
        </div>
        {controller.winner && (
          <MatchOutcome
            winner={controller.winner}
            winReason={controller.winReason}
            isRemote={controller.isRemote}
            onRestart={onRestart}
            report={controller.report}
          />
        )}
        <TableBoard
          board={board}
          onFocusLayer={onFocusLayer}
          onOpenCard={controller.preview.open}
        />
        <NoticeStack controller={controller} onReserve={() => {}} />
      </section>
      <aside className="tabletop-reference">
        <div className="tabletop-reference-body">
          {card && previewItem ? (
            <section className="tabletop-card-reference">
              <div className="tabletop-section-heading">
                <h2>{t('desktop.reference.card')}</h2>
                <span>{t('desktop.reference.actionCard')}</span>
              </div>
              <button
                type="button"
                className="tabletop-reference-art"
                onClick={() => controller.preview.open(previewItem.card)}
                aria-label={t('desktop.reference.openCard')}
              >
                <CardArt src={getCardImageUrl(previewItem.card)} trimBorder={false} />
                <span>{t('desktop.reference.details')}</span>
              </button>
              <h3>{previewItem.name}</h3>
              <p>{CARD_SUMMARIES[previewItem.card]}</p>
              <small>{t('desktop.reference.target')}</small>
              <p>{t(`desktop.hand.target.${target ?? 'none'}`)}</p>
              <small>{t('desktop.reference.effect')}</small>
              <p>{card.category === 'action' ? card.description : ''}</p>
            </section>
          ) : (
            <>
              <section className="tabletop-identity">
                <h2>{t('desktop.reference.identity')}</h2>
                <div className="tabletop-identity-role">
                  {character && (
                    <CardArt
                      src={getCardImageUrl(characterId)}
                      className="tabletop-identity-art"
                      trimBorder={false}
                    />
                  )}
                  <div>
                    {self && (
                      <p className="tabletop-identity-faction">
                        {t(`desktop.reference.faction.${self.faction}`)}
                      </p>
                    )}
                    <h3>{character?.name ?? t('desktop.reference.unassigned')}</h3>
                  </div>
                </div>
                {skills.length > 0 && (
                  <ul className="tabletop-identity-skills">
                    {skills.map((skill) => (
                      <li key={skill.name}>
                        <strong>{skill.name}</strong> {skill.description}
                      </li>
                    ))}
                  </ul>
                )}
                {characterId && (
                  <button
                    type="button"
                    className="tabletop-reference-link"
                    onClick={() => controller.preview.open(characterId)}
                  >
                    {t('desktop.reference.openCharacter')}
                    <ArrowUpRight size={14} aria-hidden />
                  </button>
                )}
              </section>
              <MatchRecentActivity />
            </>
          )}
        </div>
        <GameGuide />
      </aside>
      {children}
    </div>
  );
}
