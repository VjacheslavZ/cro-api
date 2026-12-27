import { useTranslation } from 'react-i18next';
import type { ExerciseType, ExerciseTypeProgress } from '@cro/shared';
import { ArrowRightIcon, Loader2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { getExerciseTypeLabel, getExerciseTypeDescription } from '@/shared/lib/exercise-utils.ts';

import { CycleProgress } from '../ui/CycleProgress.tsx';
import { getExerciseTypeIcon } from './exerciseTypeIcon.tsx';

interface Props {
  type: ExerciseType;
  isPending: boolean;
  onStart: () => void;
  /** Current-cycle progress of this type; nothing is shown without it or when it has 0 items. */
  progress?: ExerciseTypeProgress;
}

export function ExerciseTypeCard({ type, isPending, onStart, progress }: Props) {
  const { t } = useTranslation();
  const label = getExerciseTypeLabel(type, t);

  return (
    <div className="flex items-center gap-6 rounded-xl border bg-card p-6 transition-[box-shadow,border-color] hover:border-info hover:shadow-lg">
      <div className="flex size-16 shrink-0 items-center justify-center rounded-xl bg-muted">
        {getExerciseTypeIcon(type)}
      </div>

      <div className="min-w-0 flex-1">
        <h3 className="mb-0.5 text-lg font-semibold text-foreground">{label}</h3>
        <p className="text-sm text-muted-foreground">{getExerciseTypeDescription(type, t)}</p>
        {progress && progress.total > 0 && (
          <CycleProgress
            className="mt-3"
            done={progress.done}
            total={progress.total}
            percent={progress.percent}
            label={t('exercises.cycleProgress.typeLabel', { type: label })}
          />
        )}
      </div>

      <Button className="min-w-30 shrink-0" onClick={onStart} disabled={isPending}>
        {t('exercises.start')}
        {isPending ? (
          <Loader2Icon className="animate-spin" data-icon="inline-end" />
        ) : (
          <ArrowRightIcon data-icon="inline-end" />
        )}
      </Button>
    </div>
  );
}
