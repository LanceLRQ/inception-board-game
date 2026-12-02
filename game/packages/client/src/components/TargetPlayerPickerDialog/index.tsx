import { useState } from 'react';
import { PlayerAvatar } from '../PlayerIdentity/PlayerAvatar';
import { PlayerName } from '../PlayerIdentity/PlayerName';
// TargetPlayerPickerDialog · 选目标玩家对话框（从 LocalMatchRuntime 提炼）
//
// 适用于所有"需选目标玩家"场景：SHOOT / KICK / 念力牵引 / 共鸣 / shift 等
// 同层/跨层约束由卡牌 id 决定（参考 logic.isSameLayerRequired）
//
// 设计取舍：
//  - 死亡宣言（decree picker）仍由调用方通过 decreeSlot 渲染插入 DialogBody，
//    本 Dialog 不直接拥有 decree 状态；Stage 4 再拆出 DeathDecreePickerDialog

import type { ReactNode } from 'react';
import { Target } from 'lucide-react';
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { computeTargetOptions, type TargetDisabledReason } from './logic';

const reasonLabels: Record<TargetDisabledReason, string> = {
  sameLayer: '需同层',
  masterTarget: '不可指定梦主',
  maze: '迷宫免疫',
};

export interface TargetPlayerPickerDialogProps {
  /** 控制 open；传入 null/undefined 表示关闭 */
  pending: {
    card: string;
    move: string;
  } | null;
  mazedPlayerID?: string | null;
  viewerPlayerID: string;
  viewerLayer: number;
  players: Record<
    string,
    | { isAlive: boolean; currentLayer: number; nickname?: string; characterId?: string | null }
    | undefined
  >;
  /** 梦主的座位、本人是不是梦主、持有贿赂牌的座位：移形换影与梦境窥视效果②的目标限制要用 */
  dreamMasterID?: string;
  viewerIsMaster?: boolean;
  bribeHolderIds?: readonly string[];
  /** 本人的角色与手牌张数、梦主的角色：SHOOT 跨层的豁免（摩羯 / 恐怖分子 / 木星）要用 */
  viewerCharacterId?: string | null;
  viewerHandCount?: number;
  masterCharacterId?: string | null;
  /** 卡牌显示名（可选） */
  cardNameOf?: (cardId: string) => string;
  onPick: (targetPlayerID: string) => void | Promise<void>;
  onCancel: () => void;
  onOpenCard: (id: string) => void;
  /** 可选插槽：死亡宣言 / 额外选项（由调用方渲染） */
  decreeSlot?: ReactNode;
}

export function TargetPlayerPickerDialog({
  pending,
  viewerPlayerID,
  mazedPlayerID = null,
  viewerLayer,
  players,
  dreamMasterID,
  viewerIsMaster,
  bribeHolderIds,
  viewerCharacterId,
  viewerHandCount,
  masterCharacterId,
  cardNameOf,
  onPick,
  onCancel,
  onOpenCard,
  decreeSlot,
}: TargetPlayerPickerDialogProps) {
  const intent = pending ? `${pending.card}:${pending.move}` : '';
  const [seen, setSeen] = useState(intent);
  const [picked, setPicked] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  if (seen !== intent) {
    setSeen(intent);
    setPicked(null);
    setConfirming(false);
  }
  const open = pending != null;
  const cardName = pending?.card ? (cardNameOf?.(pending.card) ?? pending.card) : '';
  const options = computeTargetOptions({
    cardId: pending?.card,
    mazedPlayerID,
    viewerLayer,
    viewerPlayerID,
    players,
    ...(dreamMasterID !== undefined ? { dreamMasterID } : {}),
    ...(viewerIsMaster !== undefined ? { viewerIsMaster } : {}),
    ...(bribeHolderIds !== undefined ? { bribeHolderIds } : {}),
    ...(viewerCharacterId !== undefined ? { viewerCharacterId } : {}),
    ...(viewerHandCount !== undefined ? { viewerHandCount } : {}),
    ...(masterCharacterId !== undefined ? { masterCharacterId } : {}),
  }).sort((a, b) => Number(a.disabled) - Number(b.disabled));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
      blocking={false}
      size="md"
      className="tabletop-choice-dialog"
      data-testid="target-player-picker-dialog"
    >
      <DialogHeader>
        <DialogTitle>
          <span className="inline-flex items-center gap-2">
            <Target className="h-4 w-4 text-primary" aria-hidden />
            {cardName ? `${cardName} · 选择目标玩家` : '选择目标玩家'}
          </span>
        </DialogTitle>
        {pending?.card === 'action_dream_peek' && (
          <DialogDescription>只能查看已持有贿赂牌的盗梦者。</DialogDescription>
        )}
      </DialogHeader>
      <DialogBody>
        {decreeSlot}
        <div className="tabletop-target-options">
          {options.length === 0 ? (
            <span className="text-xs text-muted-foreground" data-testid="target-player-empty">
              无可选目标
            </span>
          ) : (
            options.map((opt) => (
              <div key={opt.id} className="tabletop-target-row" data-selected={picked === opt.id}>
                <PlayerAvatar
                  name={opt.name}
                  characterId={players[opt.id]?.characterId}
                  highlighted={picked === opt.id}
                  size={44}
                  onOpenCard={onOpenCard}
                />
                <button
                  type="button"
                  title={
                    opt.crossLayerAllowed ? '你的角色或世界观允许这张 SHOOT 打向别的层' : undefined
                  }
                  disabled={opt.disabled}
                  onClick={() => setPicked(opt.id)}
                  className="tabletop-target-option cursor-pointer disabled:cursor-not-allowed"
                  data-reason={opt.reason ?? undefined}
                  aria-pressed={picked === opt.id}
                  data-testid={`target-player-${opt.id}`}
                >
                  <span>
                    <strong>
                      <PlayerName name={opt.name} characterId={players[opt.id]?.characterId} />
                    </strong>
                    <small>
                      第 {opt.currentLayer} 层
                      {opt.reason
                        ? ` · ${reasonLabels[opt.reason]}`
                        : opt.crossLayerAllowed && ' · 可跨层射击'}
                    </small>
                  </span>
                </button>
              </div>
            ))
          )}
        </div>
      </DialogBody>
      <DialogFooter>
        <button
          type="button"
          className="tabletop-primary"
          data-testid="target-player-confirm"
          disabled={
            confirming ||
            picked === null ||
            !options.some((opt) => opt.id === picked && !opt.disabled)
          }
          onClick={() => {
            if (confirming || picked === null) return;
            setConfirming(true);
            void Promise.resolve(onPick(picked)).then(() => setConfirming(false));
          }}
        >
          {confirming ? '正在提交…' : '确认'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted"
          data-testid="target-player-cancel"
        >
          取消
        </button>
      </DialogFooter>
    </Dialog>
  );
}
