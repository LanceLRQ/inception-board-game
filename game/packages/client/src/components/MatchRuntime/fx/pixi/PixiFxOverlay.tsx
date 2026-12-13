import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { getCardImageUrl } from '../../../../lib/cardImages';
import { useGraphicsStore, type GraphicsQuality } from '../../../../stores/useGraphicsStore';
import type { MatchController } from '../../controllerTypes';
import { atmosphereForView } from '../../model/worldAtmosphere';
import type { PlayingCue } from '../fxQueue';
import type { PixiFxEngine } from './pixiFxEngine';

interface OverlayProps {
  controller: MatchController;
  playing: PlayingCue | null;
  children: ReactNode;
}

export function PixiFxOverlay({ controller, playing, children }: OverlayProps) {
  const quality = useGraphicsStore((s) => s.quality);
  return (
    <Overlay key={quality} controller={controller} playing={playing} quality={quality}>
      {children}
    </Overlay>
  );
}

function Overlay({
  controller,
  playing,
  children,
  quality,
}: OverlayProps & { quality: GraphicsQuality }) {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<PixiFxEngine | null>(null);
  const { view, viewerSeat } = controller;

  useEffect(() => {
    const element = host.current;
    if (!element || typeof WebGL2RenderingContext === 'undefined') return;
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import('./pixiFxEngine')
      .then(({ mountPixiFx }) => {
        if (!disposed) destroy = mountPixiFx(element, quality, setEngine);
      })
      .catch(() => {
        if (!disposed) setEngine(null);
      });
    return () => {
      disposed = true;
      destroy?.();
    };
  }, [quality]);

  useLayoutEffect(() => {
    if (!engine) return;
    const { glowRgb, secondaryRgb } = atmosphereForView(view);
    const portraits = new Map(
      Object.entries(view?.players ?? {}).map(
        ([seat, player]) => [seat, getCardImageUrl(player.characterId)] as const,
      ),
    );
    engine.update(playing, {
      viewerSeat,
      master: view?.dreamMasterID,
      portraits,
      primary: glowRgb,
      secondary: secondaryRgb,
    });
  }, [engine, playing, view, viewerSeat]);

  return (
    <>
      <div ref={host} aria-hidden className="pointer-events-none fixed inset-0 z-40" />
      {(!engine || playing?.cue.kind === 'dice') && children}
      {engine && playing?.cue.kind === 'play' && (
        <span className="ms-fx-card sr-only" data-testid="fx-played-card" aria-hidden />
      )}
    </>
  );
}
