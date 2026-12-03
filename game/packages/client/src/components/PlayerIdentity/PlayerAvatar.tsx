import type { CSSProperties } from 'react';
import { Crown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getCardImageUrl } from '../../lib/cardImages';
import { CardArt } from '../CardArt';
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip';
import { PlayerName, type PlayerNameProps } from './PlayerName';

const PORTRAITS = new Set([
  'thief_space_queen',
  'thief_apollo',
  'thief_tourist',
  'thief_capricornus',
  'thief_lord_of_war',
]);

interface PlayerAvatarProps extends PlayerNameProps {
  highlighted?: boolean;
  current?: boolean;
  master?: boolean;
  size?: number;
  className?: string;
  testId?: string;
  onOpenCard?: (id: string) => void;
}

export function PlayerAvatar({
  name,
  characterId,
  highlighted = false,
  current = false,
  master = false,
  size = 44,
  className = '',
  testId,
  onOpenCard,
}: PlayerAvatarProps) {
  const { t } = useTranslation();
  const cropped = !!characterId && PORTRAITS.has(characterId);
  return (
    <Tooltip>
      <TooltipTrigger
        className={`player-avatar ${className}`}
        data-testid={testId}
        data-highlighted={highlighted || undefined}
        data-current={current || undefined}
        data-master={master || undefined}
        style={{ '--avatar-size': `${size}px` } as CSSProperties}
        aria-label={`查看${name}角色`}
        disabled={!characterId || !onOpenCard}
        onClick={() => characterId && onOpenCard?.(characterId)}
      >
        <span
          className="player-avatar-face"
          data-cropped={cropped}
          data-character={characterId}
          data-master={characterId?.startsWith('dm_') || undefined}
        >
          {characterId ? (
            <CardArt
              src={
                cropped ? `/tabletop/portraits/${characterId}.webp` : getCardImageUrl(characterId)
              }
              fallback={name.slice(0, 1)}
              trimBorder={false}
            />
          ) : (
            name.slice(0, 1)
          )}
        </span>
        {current && <i className="player-avatar-dot" aria-hidden />}
        {master && (
          <span className="player-avatar-master" aria-hidden>
            <Crown size={Math.max(9, Math.round(size * 0.3))} />
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>
        <PlayerName name={name} characterId={characterId} />
        {master ? ` · ${t('playerAvatar.master')}` : ''}
        {current ? ` · ${t('desktop.seat.current')}` : ''}
      </TooltipContent>
    </Tooltip>
  );
}
