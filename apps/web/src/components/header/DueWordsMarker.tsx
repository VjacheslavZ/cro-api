import { useTranslation } from 'react-i18next';
import { cn } from 'cn';

interface DueWordsMarkerProps {
  /** Offsets of the dot from the nearest `relative` parent. */
  className: string;
}

/**
 * Orange dot that says there are words to review, with the same message for screen readers. Put it
 * right after the text that names the control: the message continues that name after a comma.
 * The dot is absolutely positioned, so it never changes the size of the control.
 */
export function DueWordsMarker({ className }: DueWordsMarkerProps) {
  const { t } = useTranslation();

  return (
    <>
      <span
        aria-hidden="true"
        className={cn('absolute size-2 rounded-full bg-streak-foreground', className)}
      />
      <span className="sr-only">{`, ${t('header.wordsToReview')}`}</span>
    </>
  );
}
