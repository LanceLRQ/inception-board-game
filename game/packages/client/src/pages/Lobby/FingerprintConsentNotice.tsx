import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { setFingerprintConsent, type FingerprintDecision } from '@/lib/privacyConsent';

export function FingerprintConsentNotice({
  requested = false,
  onDecision,
}: {
  requested?: boolean;
  onDecision?: (decision: FingerprintDecision) => void;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (requested) heading.current?.focus();
  }, [requested]);

  function decide(decision: FingerprintDecision) {
    setFingerprintConsent(decision);
    onDecision?.(decision);
  }

  return (
    <section aria-labelledby={titleId} className="space-y-2 rounded-lg border border-line p-3">
      <h3 id={titleId} ref={heading} tabIndex={-1} className="font-semibold">
        {t('privacy.noticeTitle')}
      </h3>
      <p className="text-sm text-dim">{t('privacy.fingerprintInfo')}</p>
      <p className="text-sm text-dim">
        {t('privacy.ageInfo')} {t('privacy.changeInfo')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 max-w-full whitespace-normal"
          onClick={() => decide('accepted')}
        >
          {t('privacy.accept')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 max-w-full whitespace-normal"
          onClick={() => decide('declined')}
        >
          {t('privacy.decline')}
        </Button>
      </div>
    </section>
  );
}
