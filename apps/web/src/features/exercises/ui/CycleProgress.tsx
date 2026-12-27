import { useTranslation } from 'react-i18next';
import { cn } from 'cn';

import { Progress } from '@/components/ui/progress';

interface CycleProgressProps {
  /** Items seen in the current cycle. */
  done: number;
  /** Items that exist now. */
  total: number;
  /** `floor(done * 100 / total)`, as computed by the API. */
  percent: number;
  /** Accessible name of the progress bar. */
  label: string;
  className?: string;
}

/**
 * Current-cycle progress of a grammar topic or exercise type: a progress bar
 * (`role="progressbar"`, `aria-valuenow` = percent) with "N%" and "done / total" below it.
 */
export function CycleProgress({ done, total, percent, label, className }: CycleProgressProps) {
  const { t } = useTranslation();

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Progress
        value={percent}
        aria-label={label}
        getAriaValueText={() => t('exercises.cycleProgress.valueText', { percent, done, total })}
      />
      <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
        <span>{t('exercises.cycleProgress.percent', { percent })}</span>
        <span>{t('exercises.cycleProgress.count', { done, total })}</span>
      </div>
    </div>
  );
}
