// 对局运行时 · 只依赖 MatchSource：状态从哪来（本机 Worker / 服务端）由来源决定
//
// 结构：控制层 useMatchController（状态推导与交互流程）+ 布局 + 掷骰弹层 DiceGatePanel + 动画层 MatchFx + 弹窗群 MatchDialogs
//   ≥1024px 用占满视口的 DesktopLayout，<1024px 用占满视口的 MobileLayout；
//   两个布局共用 MatchDialogs 中的响应弹层。

import { HandSelectionProvider } from './shared/HandSelection';
import { useBoardModel } from './model/useBoardModel';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { MatchAssetGate } from '../AssetLoadingScreen';
import type { MatchSource } from '../../match/matchSource';
import { DesktopLayout } from './desktop/DesktopLayout';
import { MatchFx } from './fx/MatchFx';
import { MatchDialogs } from './MatchDialogs';
import { MatchOutcomeSound } from './shared/MatchOutcome';
import { DiceGatePanel } from './shared/DiceGatePanel';
import { MobileLayout } from './mobile/MobileLayout';
import { useMatchController } from './useMatchController';
import { FxPlaybackContext, useFxPlayer } from './fx/useFxPlayer';
import { MatchHistoryProvider } from './shared/MatchHistoryPanel';
import { EndLocalMatch } from './shared/EndLocalMatch';

interface MatchRuntimeProps {
  readonly source: MatchSource;
  /** 顶部状态栏右上角补充文字（好友房可显示房间码） */
  readonly topRight?: React.ReactNode;
  /** 点「再来一局」时的回调 */
  readonly onRestart?: () => void;
}

export function MatchRuntime({ source, topRight, onRestart }: MatchRuntimeProps) {
  const controller = useMatchController(source);
  const boardHandle = useBoardModel(controller);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const playback = useFxPlayer(source.events, source.kind === 'fixture');
  const viewerFaction = controller.view?.players[controller.viewerSeat]?.faction;
  const topTools = (
    <>
      {topRight}
      {source.kind === 'local' && source.endMatch && onRestart && (
        <EndLocalMatch endMatch={source.endMatch} onExit={onRestart} />
      )}
    </>
  );
  return (
    <FxPlaybackContext.Provider value={playback}>
      <MatchHistoryProvider
        key={`${controller.view?.matchId}:${controller.viewerSeat}`}
        source={source}
        nicknameOf={controller.nicknameOf}
      >
        <HandSelectionProvider controller={controller}>
          <div className="ms-tabletop-runtime">
            {isDesktop ? (
              <DesktopLayout
                boardHandle={boardHandle}
                controller={controller}
                topRight={topTools}
                onRestart={onRestart}
              />
            ) : (
              <MobileLayout
                boardHandle={boardHandle}
                controller={controller}
                topRight={topTools}
                onRestart={onRestart}
              />
            )}
            {controller.winner && (
              <MatchOutcomeSound
                viewerWon={viewerFaction ? viewerFaction === controller.winner : null}
              />
            )}
            <DiceGatePanel controller={controller} />
            <MatchFx source={source} nicknameOf={controller.nicknameOf} straddle={isDesktop} />
            <MatchDialogs controller={controller} />
            <MatchAssetGate entry={controller.entryAssets} />
          </div>
        </HandSelectionProvider>
      </MatchHistoryProvider>
    </FxPlaybackContext.Provider>
  );
}
