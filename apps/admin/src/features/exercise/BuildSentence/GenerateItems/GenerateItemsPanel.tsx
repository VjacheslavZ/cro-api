/**
 * @module GenerateItemsPanel
 * @description "Generate items" flow of the Build a Sentence tab. Owns the zod-validated
 * generate form (prompt remembered per topic in localStorage `bsa_prompt_<topicId>`), the
 * editable preview, per-example Regenerate (amount 1, other sentences excluded) and "Save
 * selected" (one batch request; a 409 marks the duplicate examples). After a save the panel
 * stays open with its form values, only the saved examples leave the preview and a dismissible
 * "Saved N items" message shows until the next generate, regenerate or save starts. Errors show
 * in an Alert and keep the form values and the preview.
 * @usedBy BuildSentenceTab
 */
import { useEffect, useMemo, useState } from 'react';
import { Alert, Paper, Stack, Typography } from '@mui/material';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import {
  generateFormSchema,
  validateSelectedExamples,
  type GenerateFormData,
  type GenerateResponse,
  type PreviewExample,
} from '../schema.ts';
import { GenerateItemsForm } from './GenerateItemsForm.tsx';
import { GeneratePreview } from './GeneratePreview.tsx';
import { fromResponseItem, replaceExample, toBatchPayload } from './previewModel.ts';
import { serverMessage, useGenerateItems } from './useGenerateItems.ts';
import { duplicateIndexesOf, useSaveGeneratedItems } from './useSaveGeneratedItems.ts';

const EXCLUDE_SENTENCE_MAX_LENGTH = 300;

interface Props {
  topicId: string;
}

/**
 * Renders the generate form, notices and the preview for a topic.
 * @param props.topicId - The topic the items are generated for and saved to
 */
export function GenerateItemsPanel({ topicId }: Props) {
  const promptKey = `bsa_prompt_${topicId}`;
  const form = useForm<GenerateFormData>({
    resolver: zodResolver(generateFormSchema) as never,
    mode: 'onChange',
    defaultValues: {
      prompt: localStorage.getItem(promptKey) ?? '',
      amount: 1,
      collectionIds: [],
    },
  });
  const prompt = useWatch({ control: form.control, name: 'prompt' });
  useEffect(() => {
    localStorage.setItem(promptKey, prompt ?? '');
  }, [promptKey, prompt]);

  const [examples, setExamples] = useState<PreviewExample[] | null>(null);
  const [result, setResult] = useState<Pick<GenerateResponse, 'requested' | 'shortfall'> | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);

  const generateMutation = useGenerateItems(topicId);
  const regenerateMutation = useGenerateItems(topicId);
  const saveMutation = useSaveGeneratedItems(topicId);

  const validation = useMemo(() => validateSelectedExamples(examples ?? []), [examples]);
  const hasMarkedDuplicate = (examples ?? []).some((e) => e.selected && e.duplicate);
  const saveDisabledReason =
    validation.reason ??
    (hasMarkedDuplicate ? 'Uncheck or edit the examples marked as duplicates' : null);

  const toRequest = (values: GenerateFormData) => ({
    prompt: values.prompt.trim(),
    amount: Number(values.amount),
    collectionIds: values.collectionIds,
  });

  const handleGenerate = form.handleSubmit((values) => {
    setError(null);
    setNotice(null);
    setSavedCount(null);
    generateMutation.mutate(toRequest(values), {
      onSuccess: (data) => {
        setExamples(data.items.map(fromResponseItem));
        setResult({ requested: data.requested, shortfall: data.shortfall });
      },
      onError: (err) => setError(serverMessage(err)),
    });
  });

  const handleRegenerate = (id: string) => {
    const parsed = generateFormSchema.safeParse(form.getValues());
    if (!parsed.success || !examples) return;
    const excludeSentences = examples
      .filter((e) => e.id !== id)
      .map((e) => e.sentenceHr.trim())
      .filter((s) => s.length > 0 && s.length <= EXCLUDE_SENTENCE_MAX_LENGTH);

    setError(null);
    setNotice(null);
    setSavedCount(null);
    setRegeneratingId(id);
    regenerateMutation.mutate(
      { ...toRequest(parsed.data), amount: 1, excludeSentences },
      {
        onSuccess: (data) => {
          const [item] = data.items;
          if (!item) {
            setNotice('No new sentence was generated, so the example was left unchanged.');
            return;
          }
          setExamples((list) => (list ? replaceExample(list, id, item) : list));
        },
        onError: (err) => setError(serverMessage(err)),
        onSettled: () => setRegeneratingId(null),
      },
    );
  };

  const handleSave = () => {
    if (!examples || saveDisabledReason) return;
    const sentIds = examples.filter((e) => e.selected).map((e) => e.id);
    setError(null);
    setNotice(null);
    setSavedCount(null);
    saveMutation.mutate(toBatchPayload(examples), {
      onSuccess: () => {
        // The preview stays editable during a save, so remove what was sent, not what is checked
        // now, and keep the shortfall warning of a run that finished in the meantime.
        setExamples((list) => (list ? list.filter((e) => !sentIds.includes(e.id)) : list));
        setResult((current) => (current === result ? null : current));
        setSavedCount(sentIds.length);
      },
      onError: (err) => {
        const indexes = duplicateIndexesOf(err);
        if (indexes) {
          const duplicateIds = new Set(indexes.map((i) => sentIds[i]));
          setExamples((list) =>
            list ? list.map((e) => (duplicateIds.has(e.id) ? { ...e, duplicate: true } : e)) : list,
          );
        }
        setError(serverMessage(err));
      },
    });
  };

  const missing = result ? result.shortfall.duplicates + result.shortfall.invalid : 0;

  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Stack spacing={2}>
        <Typography variant="subtitle2">Generate items</Typography>
        <GenerateItemsForm
          form={form}
          isPending={generateMutation.isPending}
          onGenerate={handleGenerate}
        />
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {notice && (
          <Alert severity="info" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        {savedCount !== null && (
          <Alert severity="success" onClose={() => setSavedCount(null)}>
            {`Saved ${savedCount} ${savedCount === 1 ? 'item' : 'items'}`}
          </Alert>
        )}
        {result && missing > 0 && (
          <Alert severity="warning">
            {`Generated ${result.requested - missing} of ${result.requested}: ${result.shortfall.duplicates} duplicates, ${result.shortfall.invalid} invalid`}
          </Alert>
        )}
        {examples && examples.length > 0 && (
          <GeneratePreview
            examples={examples}
            errors={validation.errors}
            onChange={(changed) =>
              setExamples((list) =>
                list ? list.map((e) => (e.id === changed.id ? changed : e)) : list,
              )
            }
            onRegenerate={handleRegenerate}
            regeneratingId={regeneratingId}
            regenerateDisabled={!form.formState.isValid || generateMutation.isPending}
            saveDisabledReason={saveDisabledReason}
            isSaving={saveMutation.isPending}
            onSave={handleSave}
          />
        )}
      </Stack>
    </Paper>
  );
}
