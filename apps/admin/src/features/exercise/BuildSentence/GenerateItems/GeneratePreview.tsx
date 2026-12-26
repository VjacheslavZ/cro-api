import { Box, Button, CircularProgress, Stack, Typography } from '@mui/material';

import type { PreviewExample } from '../schema.ts';
import { PreviewExampleCard } from './PreviewExampleCard.tsx';

interface Props {
  examples: PreviewExample[];
  errors: Record<string, string>;
  onChange: (example: PreviewExample) => void;
  onRegenerate: (id: string) => void;
  regeneratingId: string | null;
  regenerateDisabled: boolean;
  saveDisabledReason: string | null;
  isSaving: boolean;
  onSave: () => void;
}

/**
 * The generated preview: one card per example and "Save selected", which is disabled with
 * the reason shown while the checked examples are not valid.
 */
export function GeneratePreview({
  examples,
  errors,
  onChange,
  onRegenerate,
  regeneratingId,
  regenerateDisabled,
  saveDisabledReason,
  isSaving,
  onSave,
}: Props) {
  const selectedCount = examples.filter((e) => e.selected).length;
  return (
    <Box>
      <Stack spacing={2}>
        {examples.map((example, index) => (
          <PreviewExampleCard
            key={example.id}
            index={index}
            example={example}
            error={errors[example.id]}
            onChange={onChange}
            onRegenerate={() => onRegenerate(example.id)}
            isRegenerating={regeneratingId === example.id}
            regenerateDisabled={regenerateDisabled || regeneratingId !== null}
          />
        ))}
      </Stack>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2 }}>
        <Button
          variant="contained"
          size="small"
          onClick={onSave}
          disabled={saveDisabledReason !== null || isSaving}
        >
          {isSaving ? <CircularProgress size={20} /> : `Save selected (${selectedCount})`}
        </Button>
        {saveDisabledReason && (
          <Typography variant="body2" color="text.secondary" data-testid="save-disabled-reason">
            {saveDisabledReason}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
