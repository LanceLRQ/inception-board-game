import { getCharacterSkillSummary } from '../../../lib/cards';
import { currentWorldView } from '../model/seatModel';
import type { StageState } from '../model/stageState';

export function MobileIdentityStrip({
  state,
  onOpenCard,
}: {
  state: StageState;
  onOpenCard: (id: string) => void;
}) {
  const roleId = state.players[state.viewerID]?.characterId;
  const role = roleId ? getCharacterSkillSummary(roleId) : null;
  const world = currentWorldView(state);
  return (
    <div className="tabletop-identity-strip" data-testid="mobile-identity-strip">
      <button type="button" disabled={!roleId} onClick={() => roleId && onOpenCard(roleId)}>
        {state.viewerID === state.dreamMasterID ? '你（梦主）' : '你'}：{role?.name || '待分配'}
      </button>
      <button type="button" disabled={!world} onClick={() => world && onOpenCard(world.id)}>
        世界观：{world?.name ?? '暂无'}
      </button>
    </div>
  );
}
