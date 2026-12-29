/**
 * @module SpeedQuizResetDialog
 * @description Shown when every learned word is passed in the current Speed Quiz cycle. Resets
 * the cycle on confirm. A failed reset is reported inside the dialog, because an alert on the
 * page would be hidden behind it.
 * @usedBy VocabularyPage
 */
import { useTranslation } from 'react-i18next';

import { useResetSpeedQuizCycle } from '@/api/dictionary.ts';
import { ErrorAlert } from '@/components/ErrorAlert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface SpeedQuizResetDialogProps {
  open: boolean;
  onReset: () => void;
  onClose: () => void;
}

/**
 * Asks whether to go through all learned words again and resets the cycle.
 * @param props.open - Whether the dialog is visible
 * @param props.onReset - Called after a successful reset; the parent should start a new quiz
 * @param props.onClose - Called when the user dismisses the dialog without a reset
 */
export function SpeedQuizResetDialog({ open, onReset, onClose }: SpeedQuizResetDialogProps) {
  const { t } = useTranslation();
  const resetCycle = useResetSpeedQuizCycle();

  const handleReset = async () => {
    try {
      await resetCycle.mutateAsync();
    } catch {
      return; // Shown through resetCycle.isError
    }
    onReset();
  };

  const handleClose = () => {
    // A dialog dismissed during the reset would still start a quiz when the reset succeeds.
    if (resetCycle.isPending) return;
    resetCycle.reset();
    onClose();
  };

  return (
    <AlertDialog open={open} onOpenChange={(isOpen) => !isOpen && handleClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('exercises.speedQuiz.cycleExhaustedTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('exercises.speedQuiz.cycleExhausted')}</AlertDialogDescription>
        </AlertDialogHeader>
        {resetCycle.isError && <ErrorAlert />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={resetCycle.isPending}>
            {t('exercises.cycle.back')}
          </AlertDialogCancel>
          {/* The dialog stays clickable during its close animation, hence the `open` check. */}
          <AlertDialogAction onClick={handleReset} disabled={resetCycle.isPending || !open}>
            {t('exercises.cycle.resetAndStart')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
