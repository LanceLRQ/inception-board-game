// 棋局·易位 Dialog（由待决状态指定的技能拥有者操作）
// docs/manual/06-dream-master.md:109-116，即将打开的金库只能与另一个未开的金库交换。

import { useState } from 'react';

import { ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

interface ChessTransposeDialogProps {
  openingLayer: number;
  vaults: readonly { layer: number; isOpened: boolean }[];
  onRespond: (...layers: [] | [number, number]) => void;
}

export function ChessTransposeDialog({
  openingLayer,
  vaults,
  onRespond,
}: ChessTransposeDialogProps) {
  const [target, setTarget] = useState<number | null>(null);
  return (
    <Dialog open size="md" data-testid="chess-transpose-panel">
      <DialogHeader>
        <DialogTitle>
          <span className="inline-flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-acc-bright" aria-hidden />
            棋局·易位
          </span>
        </DialogTitle>
        <DialogDescription>
          第 {openingLayer} 层金库即将打开，选择要与它交换的未开金库。
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <div className="flex flex-wrap gap-2">
          {vaults
            .filter((v) => v.layer !== openingLayer)
            .map((v) => {
              const picked = target === v.layer;
              return (
                <button
                  key={v.layer}
                  type="button"
                  disabled={v.isOpened}
                  aria-pressed={picked}
                  onClick={() => setTarget(v.layer)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-[11px]',
                    v.isOpened
                      ? 'border-muted bg-muted text-muted-foreground opacity-50'
                      : picked
                        ? 'border-acc bg-acc/30 text-acc-bright'
                        : 'border-border bg-card hover:border-acc/60',
                  )}
                  data-testid={`vault-${v.layer}`}
                >
                  第 {v.layer} 层{v.isOpened ? '（已开）' : ''}
                </button>
              );
            })}
        </div>
      </DialogBody>
      <DialogFooter>
        <button
          type="button"
          onClick={() => onRespond()}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
        >
          不发动
        </button>
        <button
          type="button"
          disabled={target === null}
          onClick={() => target !== null && onRespond(openingLayer, target)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-acc-bright disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="chess-confirm"
        >
          确认交换
        </button>
      </DialogFooter>
    </Dialog>
  );
}
