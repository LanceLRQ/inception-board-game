import { useMediaQuery } from '../../../../hooks/useMediaQuery';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Coins, KeyRound, LockOpen, TriangleAlert } from 'lucide-react';
import { MATCH_MAX_PLAYERS } from '@icgame/shared';
import { getCardImageUrl } from '../../../../lib/cardImages';
import { getCardName } from '../../../../lib/cards';
import { CardArt } from '../../../CardArt';
import { Die } from '../../../Die';
import { PlayerAvatar } from '../../../PlayerIdentity/PlayerAvatar';
import type { BoardLayer, BoardOccupant } from '../../model/boardModel';

interface DreamLayerCardProps {
  readonly row: BoardLayer;
  readonly focus: boolean;
  readonly onFocus: (layer: number) => void;
  readonly onOpenCard: (cardId: string) => void;
}

const vaultFaces = {
  coin: 'vault_gold',
  secret: 'vault_secret',
  hidden: 'vault_back',
  empty: 'vault_back',
} as const;

export function OccupantChip({
  occupant,
  onOpenCard,
  size = 32,
}: {
  occupant: BoardOccupant;
  onOpenCard?: (id: string) => void;
  size?: number;
}) {
  return (
    <PlayerAvatar
      name={occupant.name}
      characterId={occupant.characterId}
      highlighted={occupant.isSelf || occupant.isCurrent}
      current={occupant.isCurrent}
      master={occupant.isMaster}
      size={size}
      className="tabletop-occupant"
      testId={`occupant-${occupant.id}`}
      onOpenCard={onOpenCard}
    />
  );
}
export function DreamLayerCard({ row, focus, onFocus, onOpenCard }: DreamLayerCardProps) {
  const { t } = useTranslation();
  const mobile = useMediaQuery('(max-width: 1023px)');
  const openedIds = row.vaults.filter((vault) => vault.opened).map((vault) => vault.id);
  const [vaultView, setVaultView] = useState(() => ({
    openedIds,
    vaultId: openedIds[0],
    flipped: openedIds.length > 0,
  }));
  const openedId = openedIds.find((id) => !vaultView.openedIds.includes(id));
  if (openedId !== undefined || vaultView.openedIds.some((id) => !openedIds.includes(id))) {
    setVaultView(
      openedId === undefined
        ? { ...vaultView, openedIds }
        : { openedIds, vaultId: openedId, flipped: true },
    );
  }
  const { flipped } = vaultView;
  const vault = row.vaults.find((item) => item.id === vaultView.vaultId) ?? row.vaults[0];
  const face = vault ? vaultFaces[vault.contentType] : 'vault_back';
  const vaultName = getCardName(face);
  const layerNumber = t('board.tower.layerNumber', { layer: row.layer });
  const [lock, setLock] = useState({ value: row.heartLock, changed: false });
  if (lock.value !== row.heartLock) setLock({ value: row.heartLock, changed: true });
  const brokenLock = row.heartLock === 0;
  const heartLockLabel = brokenLock
    ? t('board.tower.heartLockBroken')
    : t('board.tower.heartLock', { n: row.heartLock });
  const nightmareCardId = row.nightmare?.cardId;
  const nightmareLabel = nightmareCardId
    ? getCardName(nightmareCardId)
    : t('board.tower.nightmareHidden');
  const vaultStatus = (item: (typeof row.vaults)[number] | undefined) =>
    item?.opened
      ? t('board.tower.vaultPublic')
      : !item || item.contentType === 'hidden'
        ? t('board.tower.vaultUnseen')
        : t(`board.tower.vaultPrivate.${item.contentType}`);
  const overflow = row.occupants.length > MATCH_MAX_PLAYERS;
  const occupants = overflow
    ? [...row.occupants].sort(
        (a, b) =>
          Number(b.isSelf || b.isCurrent || b.isMaster) -
          Number(a.isSelf || a.isCurrent || a.isMaster),
      )
    : row.occupants;
  const visibleCount = overflow ? MATCH_MAX_PLAYERS - 1 : occupants.length;
  const crowded = !mobile && occupants.length > 3;
  const avatarSize = mobile ? 32 : crowded ? 22 : 28;
  const overflowLabel = overflow
    ? t('board.tower.occupantOverflow', {
        names: row.occupants.map((o) => o.name).join(t('board.tower.nameSeparator')),
      })
    : undefined;
  return (
    <div
      className="tabletop-layer"
      data-testid={`layer-row-${row.layer}`}
      data-layer={row.layer}
      data-focus={focus}
      data-viewer-layer={row.hasViewer}
      data-unlocking={row.unlocking}
      data-flipped={flipped}
      data-crowded={crowded || undefined}
    >
      <button
        type="button"
        className="tabletop-layer-face"
        data-testid={`layer-focus-${row.layer}`}
        aria-label={t(flipped ? 'board.tower.layerBack' : 'board.tower.layerFlip', {
          layer: layerNumber,
          status: vaultStatus(vault),
        })}
        aria-pressed={flipped}
        onClick={() => {
          onFocus(row.layer);
          if (mobile && !flipped) onOpenCard(face);
          else setVaultView({ ...vaultView, flipped: !flipped });
        }}
      >
        <span className="tabletop-layer-flipper">
          <span className="tabletop-layer-front" aria-hidden={flipped}>
            <span className="tabletop-layer-texture" aria-hidden>
              {Array.from({ length: 8 }, (_, i) => (
                <span
                  key={i}
                  style={{ backgroundImage: `url(/tabletop/layers/texture-${row.layer}.webp)` }}
                />
              ))}
            </span>
            <span className="tabletop-layer-number">
              <img src={`/tabletop/layers/number-${row.layer}.webp`} alt={layerNumber} />
            </span>
          </span>
          <span className="tabletop-layer-back" aria-hidden={!flipped}>
            <CardArt
              className="tabletop-vault-cover"
              src={getCardImageUrl(face)}
              alt={vaultName}
              fallback={vaultName}
              trimBorder={false}
            />
          </span>
        </span>
      </button>
      {(flipped || row.hasViewer) && (
        <div className="tabletop-layer-badges">
          {flipped && <span className="tabletop-layer-badge">{layerNumber}</span>}
          {row.hasViewer && (
            <span className="tabletop-layer-here">{t('board.tower.herePlayer')}</span>
          )}
        </div>
      )}
      <div className="tabletop-layer-players">
        {occupants.slice(0, visibleCount).map((o) => (
          <OccupantChip key={o.id} occupant={o} onOpenCard={onOpenCard} size={avatarSize} />
        ))}
        {overflowLabel && (
          <span
            className="tabletop-occupant-overflow"
            role="img"
            title={overflowLabel}
            aria-label={overflowLabel}
          >
            +{occupants.length - visibleCount}
          </span>
        )}
      </div>
      <span
        key={row.heartLock}
        className={
          lock.changed ? 'tabletop-layer-die tabletop-layer-die-pulse' : 'tabletop-layer-die'
        }
        data-broken={brokenLock || undefined}
        role="img"
        title={heartLockLabel}
        aria-label={heartLockLabel}
      >
        {brokenLock ? (
          <LockOpen size={19} aria-hidden />
        ) : (
          <Die value={row.heartLock} size={29} label="" />
        )}
      </span>
      <div className="tabletop-layer-controls">
        {row.nightmare && (
          <button
            type="button"
            className="tabletop-nightmare"
            disabled={!nightmareCardId}
            aria-label={nightmareLabel}
            title={!mobile && (flipped || crowded) ? nightmareLabel : undefined}
            onClick={() => nightmareCardId && onOpenCard(nightmareCardId)}
          >
            <TriangleAlert size={14} aria-hidden />
            <span>{nightmareLabel}</span>
          </button>
        )}
        <div className="tabletop-layer-status">
          {row.vaults.map((v, i) => {
            const status = vaultStatus(v);
            const Icon = v.opened
              ? null
              : v.contentType === 'coin'
                ? Coins
                : v.contentType === 'secret'
                  ? KeyRound
                  : null;
            return (
              <button
                type="button"
                key={v.id}
                data-testid={`vault-thumb-${v.id}`}
                aria-label={t('board.tower.vaultStatus', { n: i + 1, status })}
                onClick={() => {
                  setVaultView({ ...vaultView, vaultId: v.id, flipped: flipped || !mobile });
                  if (mobile) onOpenCard(vaultFaces[v.contentType]);
                }}
              >
                {Icon && <Icon size={13} aria-hidden />}
                <span>
                  {row.vaults.length > 1 ? `${i + 1} · ` : ''}
                  {status}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="tabletop-layer-info"
          onClick={() => onOpenCard(flipped ? face : row.dreamCardId)}
          aria-label={t('board.tower.layerInfoLabel', { layer: layerNumber })}
        >
          {t('board.tower.layerInfo')}
        </button>
      </div>
    </div>
  );
}
