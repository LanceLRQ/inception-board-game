import { Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAudioStore } from '../../../stores/useAudioStore';

export function MatchMuteToggle() {
  const { t } = useTranslation();
  const muted = useAudioStore((state) => state.muted);
  const toggleMuted = useAudioStore((state) => state.toggleMuted);
  const Icon = muted ? VolumeX : Volume2;
  const label = t('settings.audio.matchMute');
  return (
    <button
      type="button"
      aria-pressed={muted}
      aria-label={label}
      title={label}
      data-testid="match-mute-toggle"
      onClick={toggleMuted}
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-dim hover:text-foreground aria-pressed:text-acc-bright"
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}
