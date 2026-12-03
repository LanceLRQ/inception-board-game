import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { getCardImageUrl } from '../../lib/cardImages';
import { getCardName } from '../../lib/cards';
import { CardArt } from '../CardArt';

export function CardPickerGrid({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="tabletop-card-picker-grid" data-testid={testId}>
      {children}
    </div>
  );
}

interface CardPickerTileProps {
  readonly cardId: string;
  readonly label?: string;
  readonly sublabel?: string;
  readonly selected?: boolean;
  readonly orderBadge?: string | number;
  readonly orderBadgeTestId?: string;
  readonly count?: number;
  readonly tone?: 'acc' | 'ok';
  readonly compact?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly testId?: string;
  readonly ariaLabel?: string;
  readonly title?: string;
  readonly dataAssigned?: string;
}

export function CardPickerTile({
  cardId,
  label = getCardName(cardId),
  sublabel,
  selected,
  orderBadge,
  orderBadgeTestId,
  count,
  tone = 'acc',
  compact,
  disabled,
  onClick,
  testId,
  ariaLabel,
  title,
  dataAssigned,
}: CardPickerTileProps) {
  return (
    <button
      type="button"
      className="tabletop-card-picker-tile aspect-[745/1040] overflow-clip rounded-lg border text-center disabled:cursor-not-allowed disabled:opacity-45 disabled:grayscale"
      aria-pressed={selected}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      data-assigned={dataAssigned}
      data-compact={compact || undefined}
      data-tone={tone}
    >
      <CardArt
        src={getCardImageUrl(cardId)}
        className="absolute inset-0 size-full"
        fallback={false}
      />
      <span className="tabletop-card-picker-caption">
        <span className="block font-semibold [overflow-wrap:anywhere]">{label}</span>
        {sublabel && <span className="block truncate text-[11px]">{sublabel}</span>}
      </span>
      {count !== undefined && count > 1 && (
        <span className="tabletop-card-picker-badge" data-badge="count">
          ×{count}
        </span>
      )}
      {selected && (
        <span
          className="tabletop-card-picker-badge"
          data-badge="selection"
          data-testid={orderBadge === undefined ? undefined : orderBadgeTestId}
        >
          {orderBadge ?? <Check className="size-3" aria-hidden />}
        </span>
      )}
    </button>
  );
}

export function CardMiniStrip({
  cards,
  emptyText,
}: {
  cards: readonly string[];
  emptyText: string;
}) {
  if (cards.length === 0) return <p className="text-xs text-faint">{emptyText}</p>;

  return (
    <ul className="flex flex-wrap gap-1.5" role="list">
      {cards.map((card, i) => {
        const name = getCardName(card);
        return (
          <li key={`${i}-${card}`} className="w-11" title={name}>
            <CardArt
              src={getCardImageUrl(card)}
              className="aspect-[745/1040] w-full rounded-sm border border-line bg-panel-2"
              fallback={false}
            />
            <span className="mt-0.5 block text-center text-[10px] leading-tight [overflow-wrap:anywhere]">
              {name}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
