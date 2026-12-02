// 万有引力 · 池挑选 Dialog
// docs/manual/04-action-cards.md:222-232，轮到本人的座位时显示。

import { Orbit } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { pickerLabelOf } from './logic';

export interface GravityPoolPickerDialogProps {
  open: boolean;
  pool: string[];
  /** 当前轮到的玩家 id（用于 header 文案） */
  currentPicker: string;
  /** 当前人类 viewer id（用于判断 "你" 字样） */
  viewerPlayerID: string;
  /** 玩家昵称；真人对手与 Bot 都显示对局里的昵称 */
  nicknameOf: (playerID: string) => string;
  cardNameOf?: (cardId: string) => string;
  onPick: (cardId: string) => void;
  onCancel?: () => void;
}

export function GravityPoolPickerDialog({
  open,
  pool,
  currentPicker,
  viewerPlayerID,
  nicknameOf,
  cardNameOf,
  onPick,
  onCancel,
}: GravityPoolPickerDialogProps) {
  const pickerLabel = pickerLabelOf(currentPicker, viewerPlayerID, nicknameOf);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel?.();
      }}
      blocking
      size="md"
      data-testid="gravity-pool-picker"
    >
      <DialogHeader>
        <DialogTitle>
          <span className="inline-flex items-center gap-2">
            <Orbit className="h-4 w-4 text-acc-bright" aria-hidden />
            万有引力 · 轮流挑选 · {pickerLabel}
          </span>
        </DialogTitle>
        <DialogDescription>从池中选 1 张牌加入手牌。</DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="flex flex-wrap gap-2">
          {pool.map((c, idx) => (
            <button
              key={`grav-pool-${idx}-${c}`}
              type="button"
              onClick={() => onPick(c)}
              className="rounded-full border border-acc/60 bg-card px-2.5 py-0.5 text-[11px] hover:bg-acc-soft"
              data-testid={`grav-pool-${idx}`}
            >
              {cardNameOf?.(c) ?? c}
            </button>
          ))}
        </div>
      </DialogBody>
      {onCancel && (
        <DialogFooter>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
          >
            关闭
          </button>
        </DialogFooter>
      )}
    </Dialog>
  );
}
