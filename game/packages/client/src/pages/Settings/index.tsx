import { useTranslation } from 'react-i18next';
import { useGraphicsStore } from '../../stores/useGraphicsStore';
import { ThemePicker } from '../../components/ThemePicker';
import { EffectSettings } from '../../components/EffectSettings';
import { CopyrightNotice } from '../../components/CopyrightNotice';
import { AudioControls } from '../../components/AudioControls';
import { SitePage } from '../../components/SitePage';
import { AccountSection } from './AccountSection';
import { AchievementsSection } from './AchievementsSection';
import { SettingsGroup } from './SettingsGroup';

export default function Settings() {
  const { t } = useTranslation();
  const { quality, setQuality } = useGraphicsStore();
  return (
    <SitePage title={t('settings.title')}>
      <SettingsGroup title={t('settings.sound')}>
        <AudioControls className="max-w-md" />
      </SettingsGroup>
      <SettingsGroup title={t('settings.appearance')}>
        <div className="max-w-xl space-y-3">
          <p className="text-sm text-muted-foreground">{t('settings.appearanceScope')}</p>
          <h3 className="text-sm font-semibold">{t('settings.theme')}</h3>
          <ThemePicker compact />
          <EffectSettings className="mt-5 border-t border-line pt-4" />
          <fieldset className="border-t border-line pt-3">
            <legend className="float-left mb-2 w-full text-sm font-semibold">
              {t('settings.graphics.label')}
            </legend>
            <div className="clear-both grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(['high', 'standard'] as const).map((option) => (
                <label
                  key={option}
                  className="flex min-h-11 cursor-pointer items-center justify-center rounded-md text-sm font-medium has-checked:bg-primary has-checked:text-primary-foreground has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-ring"
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name="graphics"
                    checked={quality === option}
                    onChange={() => setQuality(option)}
                  />
                  {t(`settings.graphics.${option}`)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </SettingsGroup>
      <AccountSection />
      <AchievementsSection />

      {/* 第 4 处版权展示：设置页底部（替代结算页占位，兼做结算页外的长驻入口） */}
      <CopyrightNotice variant="footer" className="mt-6 border-t border-line pt-5" />
    </SitePage>
  );
}
