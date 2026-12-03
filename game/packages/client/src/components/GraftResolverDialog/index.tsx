// 嫁接结算 Dialog · 选 2 张返牌库顶
// 对照：docs/manual/04-action-cards.md §嫁接

import { GitBranch } from 'lucide-react';
import { CardPickerGrid, CardPickerTile } from '../CardPickerTile';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

export interface GraftResolverDialogProps {
  open: boolean;
  hand: string[];
  /** 已挑选的手牌位置，按挑选顺序（第 1 张位于最顶）；按位置记录，手里有同名牌时能各选一张 */
  picked: readonly number[];
  cardNameOf?: (cardId: string) => string;
  onToggle: (index: number) => void;
  onConfirm: () => void;
  onCancel?: () => void;
}

export function GraftResolverDialog({
  open,
  hand,
  picked,
  cardNameOf,
  onToggle,
  onConfirm,
  onCancel,
}: GraftResolverDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel?.();
      }}
      blocking
      size="md"
      data-testid="graft-resolver"
    >
      <DialogHeader>
        <DialogTitle>
          <span className="inline-flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-ok" aria-hidden />
            嫁接 · 选 2 张手牌放回牌库顶
          </span>
        </DialogTitle>
        <DialogDescription>第 1 张位于最顶；顺序由挑选顺序决定。</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <CardPickerGrid>
          {hand.map((card, idx) => {
            const pickedIdx = picked.indexOf(idx);
            const isPicked = pickedIdx >= 0;
            return (
              <CardPickerTile
                key={`graft-pick-${idx}-${card}`}
                cardId={card}
                label={cardNameOf?.(card) ?? card}
                tone="ok"
                selected={isPicked}
                orderBadge={isPicked ? `#${pickedIdx + 1}` : undefined}
                onClick={() => onToggle(idx)}
                testId={`graft-card-${idx}`}
              />
            );
          })}
        </CardPickerGrid>
      </DialogBody>
      <DialogFooter>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
          >
            取消
          </button>
        )}
        <button
          type="button"
          disabled={picked.length !== 2}
          onClick={onConfirm}
          className="rounded-md bg-ok px-3 py-1.5 text-xs font-medium text-background hover:bg-ok/90 disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="graft-confirm"
        >
          确认放回
        </button>
      </DialogFooter>
    </Dialog>
  );
}
