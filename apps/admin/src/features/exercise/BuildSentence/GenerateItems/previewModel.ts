/**
 * @module previewModel
 * @description Pure helpers for the generated Build a Sentence preview: turning response items
 * into editable examples, re-splitting an edited sentence while keeping the distractors of
 * unchanged words, replacing one regenerated example and building the batch save payload.
 * @usedBy GenerateItemsPanel, PreviewExampleCard
 */
import type { GeneratedItem, GeneratedWord, PreviewExample } from '../schema.ts';
import { tokenizeSentence } from '../tokenize.ts';

let nextId = 0;

/**
 * Turns a generated item into a preview example: a client id, checked, not a duplicate.
 * @param item - An item from the generate response
 * @returns The editable preview example
 */
export function fromResponseItem(item: GeneratedItem): PreviewExample {
  nextId += 1;
  return {
    ...item,
    words: item.words.map((w) => ({ ...w, distractors: [...w.distractors] })),
    id: `example-${nextId}`,
    selected: true,
    duplicate: false,
  };
}

/**
 * Re-splits an edited sentence into word slots. A word that is unchanged at the same
 * position keeps its distractors, options and set name; changed or new words start with none.
 * Collection words whose form is no longer in the sentence are dropped.
 * @param example - The example being edited
 * @param text - The new Croatian sentence
 * @returns The updated example (the duplicate mark is cleared)
 */
export function resplitSentence(example: PreviewExample, text: string): PreviewExample {
  const tokens = tokenizeSentence(text);
  const words: GeneratedWord[] = tokens.map((wordHr, position) => {
    const previous = example.words.find((w) => w.position === position);
    if (previous && previous.wordHr === wordHr) return { ...previous };
    return { wordHr, position, distractors: [], distractorSetName: null, distractorOptions: [] };
  });
  const forms = new Set(tokens.map((t) => t.toLowerCase()));
  return {
    ...example,
    sentenceHr: tokens.join(' '),
    words,
    collectionWords: example.collectionWords.filter((c) => forms.has(c.usedAs.toLowerCase())),
    duplicate: false,
  };
}

/**
 * Replaces one example with a regenerated item, keeping its id and selection and leaving
 * every other example (and its edits) untouched.
 * @param list - All preview examples
 * @param id - The id of the example to replace
 * @param item - The regenerated item
 * @returns The new list
 */
export function replaceExample(
  list: PreviewExample[],
  id: string,
  item: GeneratedItem,
): PreviewExample[] {
  return list.map((example) =>
    example.id === id
      ? { ...fromResponseItem(item), id: example.id, selected: example.selected }
      : example,
  );
}

/** Body of POST /admin/topics/:id/build-sentence-items/batch. */
export interface BatchPayload {
  items: {
    translationRu: string;
    translationUk: string;
    translationEn: string;
    words: { wordHr: string; position: number; distractors: string[] }[];
  }[];
}

/**
 * Builds the batch save body from the checked examples, in list order (the order the
 * 409 `duplicateIndexes` refer to).
 * @param examples - All preview examples; unchecked ones are left out
 * @returns The request body
 */
export function toBatchPayload(examples: PreviewExample[]): BatchPayload {
  return {
    items: examples
      .filter((e) => e.selected)
      .map((e) => ({
        translationRu: e.translationRu.trim(),
        translationUk: e.translationUk.trim(),
        translationEn: e.translationEn.trim(),
        words: e.words.map(({ wordHr, position, distractors }) => ({
          wordHr,
          position,
          distractors: distractors.map((d) => d.trim()),
        })),
      })),
  };
}
