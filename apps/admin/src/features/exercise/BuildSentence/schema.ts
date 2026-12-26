/**
 * @module BuildSentence schema
 * @description Zod schemas and types for the Build a Sentence tab: the manual add/edit form,
 * the "Generate items" form and the generated preview examples, plus
 * `validateSelectedExamples`, which decides whether "Save selected" is allowed.
 * @usedBy AddBuildSentenceItem, BuildSentenceTab, GenerateItemsPanel, GenerateItemsForm, previewModel
 */
import { z } from 'zod';

import { sentenceKey } from './tokenize.ts';

const wordSchema = z.object({
  wordHr: z.string().min(1),
  position: z.number().int().min(0),
  distractors: z.array(z.string()).default([]),
});

export const buildSentenceSchema = z.object({
  sentenceHr: z.string().min(1, 'Required'),
  translationRu: z.string().min(1, 'Required'),
  translationUk: z.string().min(1, 'Required'),
  translationEn: z.string().min(1, 'Required'),
  sortOrder: z.coerce.number().int().min(0),
  words: z.array(wordSchema).min(1, 'Add at least one word'),
});

export type BuildSentenceFormData = z.infer<typeof buildSentenceSchema>;

export interface BuildSentenceWord {
  id: string;
  wordHr: string;
  position: number;
  distractors: string[];
}

export interface BuildSentenceItemData {
  id: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
  createdAt: string;
  words: BuildSentenceWord[];
}

export const defaultValues: BuildSentenceFormData = {
  sentenceHr: '',
  translationRu: '',
  translationUk: '',
  translationEn: '',
  sortOrder: 0,
  words: [],
};

// --- Generate items ---

export const GENERATE_PROMPT_MAX_LENGTH = 2000;
export const GENERATE_MAX_AMOUNT = 20;
export const GENERATE_MAX_COLLECTIONS = 10;
export const DISTRACTORS_PER_WORD = 5;

export const generateFormSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, 'Prompt is required')
    .max(GENERATE_PROMPT_MAX_LENGTH, `At most ${GENERATE_PROMPT_MAX_LENGTH} characters`),
  amount: z.coerce
    .number({ message: 'Enter a number' })
    .int('Enter a whole number')
    .min(1, 'At least 1')
    .max(GENERATE_MAX_AMOUNT, `At most ${GENERATE_MAX_AMOUNT}`),
  collectionIds: z
    .array(z.string())
    .max(GENERATE_MAX_COLLECTIONS, `At most ${GENERATE_MAX_COLLECTIONS} collections`),
});

export type GenerateFormData = z.infer<typeof generateFormSchema>;

/** A generated word as returned by POST .../build-sentence-items/generate. */
export interface GeneratedWord {
  wordHr: string;
  position: number;
  distractors: string[];
  distractorSetName: string | null;
  distractorOptions: string[];
}

/** A dictionary collection word a generated sentence uses. */
export interface GeneratedCollectionWord {
  wordHr: string;
  usedAs: string;
  collectionId: string;
  collectionName: string;
}

/** A generated item as returned by POST .../build-sentence-items/generate. */
export interface GeneratedItem {
  sentenceHr: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  words: GeneratedWord[];
  collectionWords: GeneratedCollectionWord[];
}

/** Response of POST /admin/topics/:id/build-sentence-items/generate. */
export interface GenerateResponse {
  requested: number;
  items: GeneratedItem[];
  shortfall: { duplicates: number; invalid: number };
}

/** A preview example: a generated item the admin can edit, select and save. */
export interface PreviewExample extends GeneratedItem {
  id: string;
  selected: boolean;
  /** Set when the batch save answered 409 for this example. */
  duplicate: boolean;
}

const previewWordSchema = z
  .object({
    wordHr: z.string().min(1),
    position: z.number().int().min(0),
    distractors: z.array(z.string()),
  })
  .superRefine((word, ctx) => {
    const keys = word.distractors.map((d) => d.trim().toLowerCase());
    let message: string | null = null;
    if (word.distractors.length !== DISTRACTORS_PER_WORD) {
      message = `"${word.wordHr}" needs exactly ${DISTRACTORS_PER_WORD} distractors (has ${word.distractors.length})`;
    } else if (keys.some((k) => k === '')) {
      message = `"${word.wordHr}" has an empty distractor`;
    } else if (keys.includes(word.wordHr.toLowerCase())) {
      message = `A distractor of "${word.wordHr}" equals the word`;
    } else if (new Set(keys).size !== keys.length) {
      message = `Distractors of "${word.wordHr}" repeat`;
    }
    if (message) ctx.addIssue({ code: 'custom', message });
  });

export const previewExampleSchema = z.object({
  translationRu: z.string().trim().min(1, 'Russian translation is required'),
  translationUk: z.string().trim().min(1, 'Ukrainian translation is required'),
  translationEn: z.string().trim().min(1, 'English translation is required'),
  words: z.array(previewWordSchema).min(1, 'Add at least one word'),
});

/** Result of `validateSelectedExamples`. */
export interface SelectedExamplesValidation {
  /** First error per example id; only checked examples are validated. */
  errors: Record<string, string>;
  /** Why "Save selected" is disabled, or null when it may be used. */
  reason: string | null;
}

/**
 * Validates the checked preview examples: the per-example rules of
 * `previewExampleSchema` plus "no two checked examples with the same sentence".
 * Unchecked examples are ignored.
 * @param examples - All preview examples
 * @returns The per-example error map and the first reason, or `reason: null` when valid
 */
export function validateSelectedExamples(examples: PreviewExample[]): SelectedExamplesValidation {
  const selected = examples.filter((e) => e.selected);
  if (selected.length === 0) return { errors: {}, reason: 'Select at least one example' };

  const errors: Record<string, string> = {};
  for (const example of selected) {
    const result = previewExampleSchema.safeParse(example);
    if (!result.success) errors[example.id] = result.error.issues[0].message;
  }

  const byKey = new Map<string, string[]>();
  for (const example of selected) {
    const key = sentenceKey(example.words.map((w) => w.wordHr));
    byKey.set(key, [...(byKey.get(key) ?? []), example.id]);
  }
  for (const ids of byKey.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) errors[id] ??= 'Same sentence as another selected example';
  }

  const firstId = selected.find((e) => errors[e.id])?.id;
  return { errors, reason: firstId ? errors[firstId] : null };
}
