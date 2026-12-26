import {
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { Autorenew } from '@mui/icons-material';

import type { PreviewExample } from '../schema.ts';
import { resplitSentence } from './previewModel.ts';
import { PreviewWordDistractors } from './PreviewWordDistractors.tsx';

interface Props {
  index: number;
  example: PreviewExample;
  error?: string;
  onChange: (example: PreviewExample) => void;
  onRegenerate: () => void;
  isRegenerating: boolean;
  regenerateDisabled: boolean;
}

const TRANSLATIONS = [
  ['translationRu', 'Russian'],
  ['translationUk', 'Ukrainian'],
  ['translationEn', 'English'],
] as const;

/**
 * One editable preview example: selection, Croatian sentence (re-split into word slots on
 * blur), translations, used collection words, per-word distractors and a Regenerate button.
 */
export function PreviewExampleCard({
  index,
  example,
  error,
  onChange,
  onRegenerate,
  isRegenerating,
  regenerateDisabled,
}: Props) {
  return (
    <Paper
      role="group"
      aria-label={`Example ${index + 1}`}
      variant="outlined"
      sx={{
        p: 2,
        borderColor: example.duplicate || (example.selected && error) ? 'error.main' : undefined,
        opacity: example.selected ? 1 : 0.6,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <FormControlLabel
          control={
            <Checkbox
              checked={example.selected}
              onChange={(event) => onChange({ ...example, selected: event.target.checked })}
            />
          }
          label={`Save example ${index + 1}`}
        />
        <Box sx={{ flex: 1 }} />
        <Button
          size="small"
          startIcon={
            isRegenerating ? <CircularProgress size={14} /> : <Autorenew fontSize="small" />
          }
          onClick={onRegenerate}
          disabled={regenerateDisabled || isRegenerating}
        >
          Regenerate
        </Button>
      </Box>

      {example.duplicate && (
        <Typography variant="body2" color="error" sx={{ mb: 1 }}>
          Duplicate: this sentence already exists in the topic or repeats in the batch
        </Typography>
      )}
      {example.selected && error && (
        <Typography variant="body2" color="error" sx={{ mb: 1 }}>
          {error}
        </Typography>
      )}

      <Stack spacing={1.5}>
        <TextField
          label="Croatian sentence"
          size="small"
          fullWidth
          value={example.sentenceHr}
          onChange={(event) => onChange({ ...example, sentenceHr: event.target.value })}
          onBlur={(event) => onChange(resplitSentence(example, event.target.value))}
        />
        {TRANSLATIONS.map(([field, label]) => (
          <TextField
            key={field}
            label={label}
            size="small"
            fullWidth
            value={example[field]}
            onChange={(event) => onChange({ ...example, [field]: event.target.value })}
          />
        ))}

        {example.collectionWords.length > 0 && (
          <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant="caption" color="text.secondary">
              Collection words:
            </Typography>
            {example.collectionWords.map((c) => (
              <Chip
                key={`${c.collectionId}-${c.wordHr}-${c.usedAs}`}
                size="small"
                label={
                  c.usedAs.toLowerCase() === c.wordHr.toLowerCase()
                    ? `${c.usedAs} · ${c.collectionName}`
                    : `${c.usedAs} (${c.wordHr}) · ${c.collectionName}`
                }
              />
            ))}
          </Box>
        )}

        {example.words.map((word) => (
          <PreviewWordDistractors
            key={`${word.position}-${word.wordHr}`}
            word={word}
            onChange={(distractors) =>
              onChange({
                ...example,
                duplicate: false,
                words: example.words.map((w) =>
                  w.position === word.position ? { ...w, distractors } : w,
                ),
              })
            }
          />
        ))}
      </Stack>
    </Paper>
  );
}
