import { useTranslation } from 'react-i18next';
import { Ban, Check } from 'lucide-react';
import { useRef, type CSSProperties, type PointerEvent } from 'react';
import { LONG_PRESS_MOVE_TOLERANCE } from '../../../lib/interactionConfig';
import { computeCardTilt, isDragPlayCommit, type computeHandFan } from '../model/handFan';
import { useCardPressDetail } from '../../../hooks/useCardPressDetail';
import { CardArt } from '../../CardArt';
import type { HandCardItem } from '../controllerTypes';
import type { CardCategory } from '../model/handDerive';

interface DockHandCardProps {
  readonly item: HandCardItem;
  readonly fan: ReturnType<typeof computeHandFan>[number] | undefined;
  readonly active: boolean;
  readonly reduced: boolean;
  readonly category: CardCategory;
  /** 目标要求的短文案；没有就不显示 */
  readonly targetText: string | null;
  /** 正在读 / 选中这张牌 */
  readonly reading: boolean;
  /** 行动阶段轮到本人但这张牌此刻打不出 */
  readonly blocked: boolean;
  readonly arriving?: boolean;
  readonly desktop: boolean;
  readonly onHover: (active: boolean) => void;
  readonly onTap: () => void;
  readonly onDetail: () => void;
  readonly onQuickPlay?: () => void;
}

export function DockHandCard({
  item,
  fan,
  active,
  reduced,
  category,
  targetText,
  reading,
  blocked,
  arriving = false,
  desktop,
  onHover,
  onTap,
  onDetail,
  onQuickPlay,
}: DockHandCardProps) {
  const { t } = useTranslation();
  const art = useRef<HTMLSpanElement>(null);
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  const { handlers } = useCardPressDetail({
    onClick: onTap,
    onDetail: () => {
      press.current = null;
      onDetail();
    },
  });

  function move(e: PointerEvent<HTMLButtonElement>) {
    handlers.onPointerMove(e);
    const start = press.current;
    const button = e.currentTarget;
    if (start && start.id === e.pointerId) {
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!button.dataset.dragging) {
        if (Math.hypot(dx, dy) <= LONG_PRESS_MOVE_TOLERANCE) return;
        // 牌面脱离横向滚动区，原按钮留在原处接收指针和键盘事件。
        const face = art.current!;
        const rect = face.getBoundingClientRect();
        button.style.setProperty('--origin-x', `${rect.left + rect.width / 2}px`);
        button.style.setProperty('--origin-y', `${rect.top + rect.height / 2}px`);
        button.style.setProperty('--face-width', `${face.offsetWidth}px`);
        button.style.setProperty('--face-height', `${face.offsetHeight}px`);
      }
      button.dataset.dragging = onQuickPlay && isDragPlayCommit(dy) ? 'ready' : 'moving';
      button.style.setProperty('--drag-x', `${dx}px`);
      button.style.setProperty('--drag-y', `${dy}px`);
      return;
    }
    if (!desktop || reduced || e.pointerType !== 'mouse') return;
    const rect = art.current!.getBoundingClientRect();
    const tilt = computeCardTilt(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      ((e.clientY - rect.top) / rect.height) * 2 - 1,
    );
    button.style.setProperty('--card-rx', `${tilt.rotateX}deg`);
    button.style.setProperty('--card-ry', `${tilt.rotateY}deg`);
    button.style.setProperty('--glare-x', `${tilt.glareX}%`);
    button.style.setProperty('--glare-y', `${tilt.glareY}%`);
  }

  function finish(e: PointerEvent<HTMLButtonElement>) {
    const start = press.current;
    if (start && start.id !== e.pointerId) return;
    press.current = null;
    const dragging = e.currentTarget.dataset.dragging;
    delete e.currentTarget.dataset.dragging;
    if (e.type !== 'pointerup' || dragging) {
      handlers.onPointerCancel(e);
      if (e.type === 'pointerup' && start && isDragPlayCommit(e.clientY - start.y)) {
        onQuickPlay?.();
      }
    } else {
      handlers.onPointerUp(e);
    }
  }

  const highlighted = reading || item.selected;
  const stateText = item.selected
    ? t('desktop.hand.state.selectedDiscard')
    : reading
      ? t('desktop.hand.state.selected')
      : blocked
        ? t('desktop.hand.state.blocked')
        : null;

  return (
    <button
      type="button"
      disabled={arriving}
      aria-hidden={arriving || undefined}
      {...handlers}
      onPointerDown={(e) => {
        if (desktop && e.button !== 0) return;
        handlers.onPointerDown(e);
        if (desktop && onQuickPlay && !arriving) {
          press.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }
      }}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onDoubleClick={onQuickPlay ?? handlers.onDoubleClick}
      onKeyDown={(e) => {
        if (!desktop || e.key !== 'Enter') handlers.onKeyDown(e);
      }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse' && !arriving) onHover(true);
      }}
      onPointerLeave={(e) => {
        handlers.onPointerLeave(e);
        if (e.pointerType === 'mouse') {
          e.currentTarget.style.removeProperty('--card-rx');
          e.currentTarget.style.removeProperty('--card-ry');
          onHover(false);
        }
      }}
      // 屏幕阅读器等辅助技术触发的合成点击（鼠标 / 触摸的点按已由指针事件处理）
      onClick={(e) => {
        if (e.detail === 0) onTap();
      }}
      onContextMenu={(e) => e.preventDefault()}
      data-testid={`card-${item.index}`}
      data-category={category}
      data-active={active || undefined}
      data-draggable={!!onQuickPlay || undefined}
      data-selected={item.selected || undefined}
      data-reading={reading || undefined}
      data-blocked={blocked || undefined}
      title={item.name}
      aria-label={stateText ? `${item.name}（${stateText}）` : item.name}
      aria-pressed={highlighted}
      className="tabletop-hand-card"
      style={
        {
          '--tilt': `${fan?.angleDeg ?? 0}deg`,
          '--arc-y': `${fan?.arcY ?? 0}px`,
          '--spread-x': `${fan?.spreadX ?? 0}px`,
          zIndex: fan?.zIndex,
          visibility: arriving ? 'hidden' : undefined,
        } as CSSProperties
      }
    >
      <span ref={art} className="tabletop-hand-art">
        <CardArt
          src={item.imageUrl}
          className="size-full"
          fallback={item.name}
          trimBorder={false}
        />
        {item.selected && (
          <span className="tabletop-hand-badge">
            <Check size={14} aria-hidden />
          </span>
        )}
        {blocked && (
          <span className="tabletop-hand-badge">
            <Ban size={14} aria-hidden />
          </span>
        )}
      </span>
      <span className="tabletop-card-label">{item.name}</span>
      <span className="sr-only">{targetText}</span>
    </button>
  );
}
