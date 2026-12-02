// 桌面与移动共用的牌桌，展示梦境层、牌堆与最近的对局动态。

import { useTranslation } from 'react-i18next';
import type { BoardModel } from '../../model/boardModel';
import { PileRow } from '../../shared/PileRow';
import { LayerCards } from './LayerCards';

interface TableBoardProps {
  readonly board: BoardModel;
  readonly onFocusLayer: (layer: number) => void;
  readonly onOpenCard: (cardId: string) => void;
}

export function TableBoard({ board, onFocusLayer, onOpenCard }: TableBoardProps) {
  const { t } = useTranslation();
  return (
    <div className="tabletop-board-body">
      <LayerCards
        className="flex-1"
        layers={board.layers}
        focusLayer={board.focusLayer}
        onFocus={onFocusLayer}
        onOpenCard={onOpenCard}
      />
      <PileRow deck={board.deck} piles={board.piles} onOpenCard={onOpenCard} />
      <p className="tabletop-event" role="status" aria-live="polite">
        <span aria-hidden>↳</span>
        {board.activity
          ? t(`board.activity.${board.activity.kind}`, board.activity.params)
          : '选中一张手牌，准备你的行动。'}
      </p>
    </div>
  );
}
