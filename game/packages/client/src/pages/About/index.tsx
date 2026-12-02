import { useTranslation } from 'react-i18next';
import { CopyrightNotice } from '../../components/CopyrightNotice';

export default function About() {
  const { t } = useTranslation();
  return (
    <div className="flex-1 bg-background p-4 text-foreground">
      <h1 className="mb-4 text-2xl font-bold">{t('about.title')}</h1>
      <p className="text-dim">{t('about.intro')}</p>

      <section className="mt-6 max-w-prose space-y-2">
        <h2 className="text-lg font-semibold">{t('privacy.dataTitle')}</h2>
        <p className="text-dim">
          {t('privacy.fingerprintInfo')} {t('privacy.accountInfo')}
        </p>
        <p className="text-dim">
          {t('privacy.changeInfo')} {t('privacy.withdrawInfo')}
        </p>
      </section>
      <section className="mt-6 max-w-prose space-y-2">
        <h2 className="text-lg font-semibold">{t('privacy.ageTitle')}</h2>
        <p className="text-dim">{t('privacy.ageInfo')}</p>
      </section>
      {/* 第 2 处版权展示：关于页完整声明 */}
      <CopyrightNotice variant="full" className="mt-6" />
    </div>
  );
}
