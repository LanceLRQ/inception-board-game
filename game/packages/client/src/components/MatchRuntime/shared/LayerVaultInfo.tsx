import type { MatchView } from '@icgame/game-engine';
import { useTranslation } from 'react-i18next';

export function LayerVaultInfo({
  view,
  layer,
  peek = false,
  lockHint,
}: {
  view: Pick<MatchView, 'layers' | 'knownVaults' | 'vaults'>;
  layer: number;
  peek?: boolean;
  lockHint?: string;
}) {
  const { t } = useTranslation();
  const locks = view.layers[layer]?.heartLockValue;
  const memory = view.knownVaults[layer];
  const vault = view.vaults.find((item) => item.layer === layer);
  const content = peek ? memory : (vault?.contentType ?? memory);
  let status = peek ? 'peekUnseen' : 'vaultUnknown';
  if (content) {
    if (peek) status = 'peekSeen';
    else if (vault?.isOpened) status = 'vaultPublic';
    else if (vault?.contentType && vault.contentType !== memory) status = 'vaultKnown';
    else status = 'vaultMemory';
  }
  return (
    <span className="flex flex-wrap gap-x-2 text-xs leading-relaxed text-dim">
      {locks !== undefined && <span>{lockHint ?? t('response.locksLeft', { count: locks })}</span>}
      <span>
        {t(`response.${status}`, { content: content && t(`board.tower.vaultContent.${content}`) })}
      </span>
    </span>
  );
}
