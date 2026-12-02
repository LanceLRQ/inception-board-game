import { useTranslation } from 'react-i18next';
import type { MatchRuleSelection } from '@/lib/matchRules';

export function MatchRuleOptions({
  value,
  onChange,
}: {
  value: MatchRuleSelection;
  onChange: (value: MatchRuleSelection) => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      {(['exCardsEnabled', 'expansionEnabled'] as const).map((rule) => (
        <label key={rule} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value[rule]}
            onChange={(event) => onChange({ ...value, [rule]: event.target.checked })}
          />
          {t(`matchRules.${rule}`)}
        </label>
      ))}
    </div>
  );
}
