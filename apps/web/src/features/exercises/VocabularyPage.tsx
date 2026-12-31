/**
 * @module VocabularyPage
 * @description Vocabulary exercises hub. Offers the "Learn Words" guided flow and four
 * individual practice modes (word-to-translate, translate-to-word, letter-pick, matching).
 * Each mode starts a DictionaryPracticeSession and navigates to DictionaryPracticePage.
 * Speed Quiz serves only learned words not passed in the current cycle; when none are left, a
 * dialog offers to reset the cycle and start again.
 * @usedBy AppRouter (/exercises/vocabulary)
 */
import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import {
  ArrowRightIcon,
  EarIcon,
  Grid3x3Icon,
  GraduationCapIcon,
  LanguagesIcon,
  RefreshCwIcon,
  TimerIcon,
  TriangleAlertIcon,
  TypeIcon,
} from 'lucide-react';
import { cn } from 'cn';

import { ErrorAlert } from '@/components/ErrorAlert';
import { PageContainer } from '@/components/PageContainer';
import { Spinner } from '@/components/Spinner';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';

import {
  isNotEnoughLearnedWordsError,
  useDictionaryReviewDueCount,
  useStartDictionaryPractice,
  useStartSpeedQuiz,
} from '../../api/dictionary';
import { useLaunchDictionaryReview } from '../../shared/hooks/useLaunchDictionaryReview.ts';
import { SpeedQuizResetDialog } from './SpeedQuiz/SpeedQuizResetDialog';

type ExerciseDirection = 'word-to-translate' | 'translate-to-word' | 'letter-pick' | 'matching';

const SESSION_WORD_COUNT = 10;

type ModeTone = 'blue' | 'amber' | 'teal' | 'neutral';

/** Border / background / icon colours for the featured (tinted) and plain mode cards. */
const toneClass: Record<ModeTone, { card: string; disc: string; accent: string }> = {
  blue: {
    card: 'border-2 border-info-border bg-info-muted enabled:hover:border-info',
    disc: 'bg-info-muted',
    accent: 'text-primary',
  },
  amber: {
    card: 'border-2 border-warning-border bg-warning-muted enabled:hover:border-warning',
    disc: 'bg-warning-muted',
    accent: 'text-warning',
  },
  teal: {
    card: 'border-2 border-teal-200 bg-teal-50 enabled:hover:border-teal-300 dark:border-teal-500/40 dark:bg-teal-500/15 dark:enabled:hover:border-teal-400',
    disc: 'bg-teal-100 dark:bg-teal-500/20',
    accent: 'text-teal-600 dark:text-teal-400',
  },
  neutral: {
    card: 'border bg-card enabled:hover:border-info',
    disc: 'bg-muted',
    accent: 'text-muted-foreground',
  },
};

interface ModeCardProps {
  tone: ModeTone;
  icon: ReactNode;
  title: ReactNode;
  description: string;
  loading?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/** One clickable row on the vocabulary hub: icon disc, title, description, arrow. */
function ModeCard({ tone, icon, title, description, loading, disabled, onClick }: ModeCardProps) {
  const tones = toneClass[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex w-full items-center gap-6 rounded-xl p-6 text-left transition-[box-shadow,border-color] outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:shadow-lg disabled:cursor-default',
        tones.card,
        disabled && !loading && 'opacity-60',
      )}
    >
      <div
        className={cn(
          'flex size-16 shrink-0 items-center justify-center rounded-xl [&_svg]:size-8',
          tones.disc,
          tones.accent,
        )}
      >
        {loading ? <Spinner className="text-current" /> : icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 flex items-center gap-2 text-lg font-semibold text-foreground">
          {title}
        </div>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <ArrowRightIcon className={cn('size-6 shrink-0', tones.accent)} />
    </button>
  );
}

export function VocabularyPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const collectionId = searchParams.get('collectionId');
  const startPractice = useStartDictionaryPractice();
  const startSpeedQuiz = useStartSpeedQuiz();
  const { data: reviewDueCount } = useDictionaryReviewDueCount();
  const {
    launch: handleStartReview,
    loading: reviewLoading,
    error: reviewError,
    clearError: clearReviewError,
  } = useLaunchDictionaryReview('/exercises/vocabulary');
  const [pendingDirection, setPendingDirection] = useState<ExerciseDirection | null>(null);
  const [speedQuizLoading, setSpeedQuizLoading] = useState(false);
  const [speedQuizError, setSpeedQuizError] = useState<'notEnoughWords' | 'general' | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const speedQuizLaunchingRef = useRef(false);

  /** Drops the alerts of earlier launches, so only the alert of the last one is shown. */
  const clearErrors = () => {
    setSpeedQuizError(null);
    startPractice.reset();
    clearReviewError();
  };

  const launchSpeedQuiz = async () => {
    // A ref, because a second call can come before the loading state is rendered
    if (speedQuizLaunchingRef.current) return;
    speedQuizLaunchingRef.current = true;
    setSpeedQuizLoading(true);
    clearErrors();
    try {
      const result = await startSpeedQuiz.mutateAsync();
      if (result.cycleExhausted) {
        setResetDialogOpen(true);
        return;
      }
      navigate('/exercises/vocabulary/speed-quiz', {
        state: {
          items: result.items,
          totalQuestions: result.totalQuestions,
          sessionId: result.sessionId,
          distractorPool: result.distractorPool,
        },
      });
    } catch (err) {
      setSpeedQuizError(isNotEnoughLearnedWordsError(err) ? 'notEnoughWords' : 'general');
    } finally {
      speedQuizLaunchingRef.current = false;
      setSpeedQuizLoading(false);
    }
  };

  const handleCycleReset = () => {
    setResetDialogOpen(false);
    void launchSpeedQuiz();
  };

  const handleStart = async (direction: ExerciseDirection) => {
    setPendingDirection(direction);
    clearErrors();
    try {
      const result = await startPractice.mutateAsync({
        count: SESSION_WORD_COUNT,
        exerciseType: direction,
      });
      navigate(`/dictionary/practice/${result.sessionId}`, {
        state: {
          items: result.items,
          totalQuestions: result.totalQuestions,
          direction,
          backPath: '/exercises/vocabulary',
        },
      });
    } catch {
      // Error handled by mutation state
    } finally {
      setPendingDirection(null);
    }
  };

  const exercises: {
    direction: ExerciseDirection;
    icon: ReactNode;
    titleKey: string;
    descKey: string;
  }[] = [
    {
      direction: 'word-to-translate',
      icon: <LanguagesIcon className="text-primary" />,
      titleKey: 'exercises.vocabulary.wordToTranslate',
      descKey: 'exercises.vocabulary.wordToTranslateDesc',
    },
    {
      direction: 'translate-to-word',
      icon: <TypeIcon className="text-purple-600 dark:text-purple-400" />,
      titleKey: 'exercises.vocabulary.translateToWord',
      descKey: 'exercises.vocabulary.translateToWordDesc',
    },
    {
      direction: 'letter-pick',
      icon: <Grid3x3Icon className="text-success" />,
      titleKey: 'exercises.vocabulary.letterPick',
      descKey: 'exercises.vocabulary.letterPickDesc',
    },
    {
      direction: 'matching',
      icon: <EarIcon className="text-warning" />,
      titleKey: 'exercises.vocabulary.matching',
      descKey: 'exercises.vocabulary.matchingDesc',
    },
  ];

  /** One launch at a time: a second one would drop the alert of the first or add its own. */
  const anyPending = speedQuizLoading || reviewLoading || pendingDirection !== null;

  return (
    <PageContainer size="md" className="py-12">
      <div className="mx-auto max-w-3xl">
        {/* Page header */}
        <h1 className="mb-1 text-3xl font-bold text-foreground">
          {t('exercises.vocabulary.title')}
        </h1>
        <p className="mb-8 text-muted-foreground">{t('exercises.vocabulary.subtitle')}</p>

        {startPractice.isError && (
          <ErrorAlert message={t('dictionary.practice.noWords')} className="mb-4" />
        )}
        {speedQuizError === 'general' && <ErrorAlert className="mb-4" />}
        {speedQuizError === 'notEnoughWords' && (
          <Alert className="mb-4 border-warning-border text-warning-muted-foreground">
            <TriangleAlertIcon />
            <AlertTitle>{t('exercises.speedQuiz.notEnoughWords')}</AlertTitle>
          </Alert>
        )}
        {reviewError && (
          <Alert className="mb-4 border-warning-border text-warning-muted-foreground">
            <TriangleAlertIcon />
            <AlertTitle>{t('dictionary.review.noWordsDue')}</AlertTitle>
          </Alert>
        )}

        <div className="flex flex-col gap-4">
          {/* Featured: Learn Words */}
          <ModeCard
            tone="blue"
            icon={<GraduationCapIcon />}
            title={t('exercises.vocabulary.learnWords')}
            description={t('exercises.vocabulary.learnWordsDesc')}
            onClick={() =>
              navigate(
                `/exercises/vocabulary/learn${collectionId ? `?collectionId=${collectionId}` : ''}`,
              )
            }
          />

          {/* Featured: Speed Quiz */}
          <ModeCard
            tone="amber"
            icon={<TimerIcon />}
            title={t('exercises.vocabulary.speedQuiz')}
            description={t('exercises.vocabulary.speedQuizDesc')}
            loading={speedQuizLoading}
            disabled={anyPending}
            onClick={launchSpeedQuiz}
          />

          {/* Featured: Revision (FSRS) */}
          <ModeCard
            tone="teal"
            icon={<RefreshCwIcon />}
            title={
              <>
                {t('exercises.vocabulary.revision')}
                {!!reviewDueCount && (
                  <Badge className="bg-teal-600 font-bold text-white dark:bg-teal-500 dark:text-teal-950">
                    {reviewDueCount}
                  </Badge>
                )}
              </>
            }
            description={t('exercises.vocabulary.revisionDesc')}
            loading={reviewLoading}
            disabled={anyPending}
            onClick={() => {
              clearErrors();
              void handleStartReview();
            }}
          />

          {/* Section label */}
          <p className="mt-2 mb-1 text-[0.7rem] font-bold tracking-wider text-muted-foreground uppercase">
            {t('exercises.vocabulary.practiceModesLabel')}
          </p>

          {/* Individual practice modes */}
          {exercises.map(({ direction, icon, titleKey, descKey }) => (
            <ModeCard
              key={direction}
              tone="neutral"
              icon={icon}
              title={t(titleKey)}
              description={t(descKey)}
              loading={pendingDirection === direction}
              disabled={anyPending}
              onClick={() => handleStart(direction)}
            />
          ))}
        </div>
      </div>

      <SpeedQuizResetDialog
        open={resetDialogOpen}
        onReset={handleCycleReset}
        onClose={() => setResetDialogOpen(false)}
      />
    </PageContainer>
  );
}
