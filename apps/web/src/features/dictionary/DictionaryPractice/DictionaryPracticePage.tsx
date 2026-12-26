import { useState, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { DictionaryPracticeItem } from '@cro/shared';
import { SquareIcon } from 'lucide-react';

import { ErrorAlert } from '@/components/ErrorAlert';
import { PageContainer } from '@/components/PageContainer';
import { Button } from '@/components/ui/button';
import { useKeyboardKeeper } from '@/shared/hooks/useKeyboardKeeper.ts';
import { splitAnswerVariants } from '@/shared/lib/content-utils.ts';

import { useAppDispatch } from '../../../store';
import { useFinishDictionaryPractice } from '../../../api/dictionary.ts';
import { fetchMe } from '../../../api/auth.ts';
import { TextInputExercise } from '../../exercises/TextInputExercise/TextInputExercise.tsx';
import { LetterPickExercise } from '../../exercises/LetterPickExercise/LetterPickExercise.tsx';
import { MatchingExercise } from '../../exercises/MatchingExercise/MatchingExercise.tsx';
import { StopExerciseDialog } from '../../exercises/StopExerciseDialog';

/**
 * Route: /dictionary/practice/:sessionId
 *
 * Active dictionary practice session page. Renders one exercise item at a
 * time, advancing through the item list received via `location.state`. On the
 * last item it calls `finishPractice`, awards XP/streak, and navigates to
 * DictionaryPracticeResultsPage. The direction is sent as `exerciseType`, so a
 * correct answer completes that exercise type for the word.
 *
 * Supports four exercise directions via `state.direction`:
 * - `word-to-translate` — show Croatian word, type translation
 * - `translate-to-word` — show translation, type Croatian word
 * - `letter-pick` — assemble the Croatian word from shuffled letters
 * - `matching` — match all pairs at once (MatchingExercise, bulk completion)
 *
 * In the two typed directions any one variant of the answer (split on `,` `;` `/`) is accepted
 * (`acceptVariants`); after a correct answer a multi-variant answer is shown in full.
 *
 * A "Stop" button opens a confirmation dialog before abandoning the session.
 *
 * Reached from: MyDictionaryPage practice start flow.
 */

interface PracticeLocationState {
  items: DictionaryPracticeItem[];
  totalQuestions: number;
  direction?: 'word-to-translate' | 'translate-to-word' | 'letter-pick' | 'matching';
  backPath?: string;
}

interface PracticeAnswer {
  wordId: string;
  givenAnswer: string;
  isCorrect: boolean;
}

export function DictionaryPracticePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { sessionId } = useParams<{ sessionId: string }>();
  const location = useLocation();
  const state = location.state as PracticeLocationState | null;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<PracticeAnswer[]>([]);
  const [stopDialogOpen, setStopDialogOpen] = useState(false);
  const finishPractice = useFinishDictionaryPractice();

  // Typed directions: keep the mobile keyboard open from one word to the next.
  useKeyboardKeeper(state?.direction !== 'letter-pick' && state?.direction !== 'matching');

  const handleAnswer = useCallback(
    async (answer: { itemId: string; givenAnswer: string; isCorrect: boolean }) => {
      const practiceAnswer: PracticeAnswer = {
        wordId: answer.itemId,
        givenAnswer: answer.givenAnswer,
        isCorrect: answer.isCorrect,
      };
      const updatedAnswers = [...answers, practiceAnswer];
      setAnswers(updatedAnswers);

      if (!state) return;

      if (currentIndex + 1 >= state.items.length) {
        try {
          const result = await finishPractice.mutateAsync({
            sessionId: sessionId!,
            answers: updatedAnswers,
            exerciseType: state.direction,
          });
          dispatch(fetchMe());
          navigate(`/dictionary/practice/results/${sessionId}`, {
            state: {
              correctAnswers: result.correctAnswers,
              totalQuestions: result.totalQuestions,
              xpEarned: result.xpEarned,
              currentStreak: result.currentStreak,
              backPath: state?.backPath,
            },
            replace: true,
          });
        } catch {
          // Error handled by mutation state
        }
      } else {
        setCurrentIndex((prev) => prev + 1);
      }
    },
    [answers, currentIndex, state, sessionId, finishPractice, dispatch, navigate],
  );

  const handleBulkComplete = useCallback(
    async (bulkAnswers: PracticeAnswer[]) => {
      if (!state) return;
      try {
        const result = await finishPractice.mutateAsync({
          sessionId: sessionId!,
          answers: bulkAnswers,
          exerciseType: state.direction,
        });
        dispatch(fetchMe());
        navigate(`/dictionary/practice/results/${sessionId}`, {
          state: {
            correctAnswers: result.correctAnswers,
            totalQuestions: result.totalQuestions,
            xpEarned: result.xpEarned,
            currentStreak: result.currentStreak,
            backPath: state.backPath,
          },
          replace: true,
        });
      } catch {
        // Error handled by mutation state
      }
    },
    [state, sessionId, finishPractice, dispatch, navigate],
  );

  if (!state || !state.items || state.items.length === 0) {
    return (
      <PageContainer size="sm" className="py-8">
        <ErrorAlert />
      </PageContainer>
    );
  }

  const { items, direction } = state;

  const stopDialog = (
    <StopExerciseDialog
      open={stopDialogOpen}
      onClose={() => setStopDialogOpen(false)}
      onConfirm={() => navigate(state.backPath ?? '/exercises/vocabulary')}
    />
  );

  if (direction === 'matching') {
    return (
      <PageContainer size="md" className="py-8">
        <div className="mb-4 flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setStopDialogOpen(true)}>
            <SquareIcon data-icon="inline-start" />
            {t('exercises.session.stop')}
          </Button>
        </div>

        {finishPractice.isError && <ErrorAlert className="mb-4" />}

        <MatchingExercise items={items} onComplete={handleBulkComplete} />

        {stopDialog}
      </PageContainer>
    );
  }

  const reverseDirection = direction === 'translate-to-word';
  const currentItem = items[currentIndex];

  const prompt = reverseDirection ? currentItem.translation : currentItem.wordHr;
  const correctAnswer = reverseDirection ? currentItem.wordHr : currentItem.translation;
  const instruction = reverseDirection
    ? t('dictionary.practice.translateInstruction')
    : t('dictionary.practice.instruction');
  const placeholder = reverseDirection
    ? t('dictionary.practice.translatePlaceholder')
    : t('dictionary.practice.placeholder');
  const correctMessage =
    splitAnswerVariants(correctAnswer).length > 1
      ? t('dictionary.practice.correctAllMeanings', { answer: correctAnswer })
      : t('dictionary.practice.correct');

  return (
    <PageContainer size="sm" className="py-8">
      {finishPractice.isError && <ErrorAlert className="mb-4" />}

      {direction === 'letter-pick' && (
        <LetterPickExercise
          key={currentItem.wordId}
          itemId={currentItem.wordId}
          wordHr={currentItem.wordHr}
          translation={currentItem.translation}
          wordToSpeak={currentItem.wordHr}
          progress={{ currentIndex, total: items.length, onStop: () => setStopDialogOpen(true) }}
          onAnswer={handleAnswer}
        />
      )}

      {direction !== 'letter-pick' && (
        <TextInputExercise
          key={currentItem.wordId}
          itemId={currentItem.wordId}
          correctAnswer={correctAnswer}
          acceptVariants
          placeholder={placeholder}
          wordToSpeak={currentItem.wordHr}
          progress={{ currentIndex, total: items.length, onStop: () => setStopDialogOpen(true) }}
          prompt={
            <div className="mb-4">
              <p className="text-sm text-muted-foreground">{instruction}</p>
              <p className="mt-2 text-2xl">{prompt}</p>
            </div>
          }
          correctMessage={correctMessage}
          incorrectMessage={t('dictionary.practice.incorrect', {
            answer: correctAnswer,
          })}
          onAnswer={handleAnswer}
        />
      )}

      {stopDialog}
    </PageContainer>
  );
}
