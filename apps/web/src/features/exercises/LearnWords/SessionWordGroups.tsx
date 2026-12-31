import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { PracticeWordProgress } from '@cro/shared';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';

interface SessionWordGroupsProps {
  /** Already in display order. */
  words: PracticeWordProgress[];
}

/**
 * The words of a finished Learn Words session in two groups, "Learned" and "In progress".
 * A group without words is not rendered. The groups follow `isLearned`, not the percent, which
 * can round to 100 for a word that is not learned yet.
 */
export function SessionWordGroups({ words }: SessionWordGroupsProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-6">
      <WordGroup
        title={t('exercises.learnWords.learned')}
        words={words.filter((word) => word.isLearned)}
      />
      <WordGroup
        title={t('exercises.learnWords.inProgress')}
        words={words.filter((word) => !word.isLearned)}
      />
    </div>
  );
}

function WordGroup({ title, words }: { title: string; words: PracticeWordProgress[] }) {
  const titleId = useId();

  if (words.length === 0) return null;

  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {/* Safari drops the list semantics of a `list-style: none` list without an explicit role */}
      <ul role="list" className="flex flex-col gap-2">
        {words.map((word) => (
          <WordItem key={word.wordId} word={word} />
        ))}
      </ul>
    </section>
  );
}

function WordItem({ word }: { word: PracticeWordProgress }) {
  const { t } = useTranslation();
  const percent = `${word.progressPercent}%`;

  return (
    <li className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
      {/* Long words wrap, so the progress column always keeps its place */}
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="text-sm font-semibold text-foreground">{word.wordHr}</p>
        <p className="text-xs text-muted-foreground">{word.translation}</p>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {word.isLearned ? (
          <Badge variant="outline" className="border-success text-[0.7rem] text-success">
            {t('exercises.learnWords.learned')}
          </Badge>
        ) : (
          <>
            <Progress
              value={word.progressPercent}
              aria-label={t('exercises.learnWords.wordProgressLabel', { word: word.wordHr })}
              // The default text follows the browser locale and can differ from the visible number
              getAriaValueText={() => percent}
              className="w-16 **:data-[slot=progress-indicator]:rounded-full **:data-[slot=progress-track]:h-1.5 sm:w-24"
            />
            <span className="min-w-8 text-right text-xs text-muted-foreground tabular-nums">
              {percent}
            </span>
          </>
        )}
      </div>
    </li>
  );
}
