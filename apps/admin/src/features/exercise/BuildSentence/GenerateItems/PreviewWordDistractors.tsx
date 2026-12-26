import { Autocomplete, Box, Chip, TextField } from '@mui/material';

import { DISTRACTORS_PER_WORD, type GeneratedWord } from '../schema.ts';

interface Props {
  word: GeneratedWord;
  onChange: (distractors: string[]) => void;
}

/**
 * Distractor picker for one preview word: a multi-select over `distractorOptions` that also
 * accepts typed words, with the Distractor Set name when one was used.
 */
export function PreviewWordDistractors({ word, onChange }: Props) {
  const count = word.distractors.length;
  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
      <Autocomplete
        multiple
        freeSolo
        size="small"
        sx={{ flex: 1 }}
        options={word.distractorOptions}
        value={word.distractors}
        onChange={(_event, value) =>
          onChange(value.map((v) => v.trim()).filter((v) => v.length > 0))
        }
        renderInput={(params) => (
          <TextField
            {...params}
            label={`${word.position + 1}. ${word.wordHr}`}
            error={count !== DISTRACTORS_PER_WORD}
            helperText={`${count}/${DISTRACTORS_PER_WORD} distractors`}
          />
        )}
      />
      {word.distractorSetName && (
        <Chip size="small" variant="outlined" label={`Set: ${word.distractorSetName}`} />
      )}
    </Box>
  );
}
