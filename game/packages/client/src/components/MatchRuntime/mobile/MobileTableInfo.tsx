import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react';
import type { MatchController } from '../controllerTypes';
import type { StageState } from '../model/stageState';
import { buildSeatViews, currentWorldView } from '../model/seatModel';
import { markersBySeat } from '../seatMarkers';
import { awaitedSeatIDs } from '../awaitingNotice';
import { Dialog, DialogTitle } from '../../ui/dialog';
import { PlayerAvatar } from '../../PlayerIdentity/PlayerAvatar';
import { PlayerName } from '../../PlayerIdentity/PlayerName';
import { SeatStatusBadges } from '../../SeatStatusBadges';

/** 层条保留头像；较长的同桌状态和世界观按需阅读。 */
export function MobileTableInfo({
  controller,
  state,
}: {
  controller: MatchController;
  state: StageState;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const world = currentWorldView(state);
  const seats = buildSeatViews(
    state,
    controller.stage ? markersBySeat(controller.stage.seats) : undefined,
    controller.view ? awaitedSeatIDs(controller.view, state.viewerID) : [],
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        同桌与世界观
      </button>
      <Dialog open={open} onOpenChange={setOpen} blocking={false} data-testid="mobile-table-info">
        <DialogTitle>同桌与世界观</DialogTitle>
        <div className="tabletop-mobile-seat-list">
          {seats.map((seat) => (
            <div key={seat.id}>
              <PlayerAvatar
                name={seat.nickname}
                characterId={seat.characterId}
                highlighted={seat.isViewer || seat.isCurrent}
                current={seat.isCurrent}
                master={seat.isMaster}
                onOpenCard={(id) => {
                  setOpen(false);
                  controller.preview.open(id);
                }}
              />
              <div>
                <strong>
                  <PlayerName name={seat.nickname} characterId={seat.characterId} />
                  {seat.isMaster && (
                    <span className="tabletop-master-badge">
                      <Crown size={11} aria-hidden />
                      {t('desktop.seat.master')}
                    </span>
                  )}
                  {seat.isViewer && (
                    <span className="tabletop-self-badge">{t('desktop.seat.self')}</span>
                  )}
                </strong>
                <p className="tabletop-player-status">
                  {seat.isCurrent && (
                    <span className="tabletop-turn-label">{t('desktop.seat.current')}</span>
                  )}
                  <span>{seat.isLost ? '迷失层' : `${seat.layer} 层`}</span>
                  <span>手牌 {seat.handCount}</span>
                  {seat.isAwaited && <span>应答中</span>}
                </p>
                <SeatStatusBadges markers={seat.markers} seatId={seat.id} size="sm" />
              </div>
            </div>
          ))}
        </div>
        {world && (
          <section className="tabletop-world">
            <strong>{world.name}</strong>
            <p>{world.description}</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                controller.preview.open(world.id);
              }}
            >
              查看完整说明 ↗
            </button>
          </section>
        )}
      </Dialog>
    </>
  );
}
