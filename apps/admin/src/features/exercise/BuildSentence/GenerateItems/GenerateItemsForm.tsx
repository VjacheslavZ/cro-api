/**
 * @module GenerateItemsForm
 * @description The "Generate items" form: Prompt, Amount and Dictionary Collections (an
 * Autocomplete of GET /admin/dictionary-collections, labelled with `nameEn`). The form state is
 * owned by GenerateItemsPanel; Generate is disabled while the form is invalid or a request runs.
 * @usedBy GenerateItemsPanel
 */
import { Autocomplete, Box, Button, CircularProgress, TextField } from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { Controller, type UseFormReturn } from 'react-hook-form';

import { apiClient } from '../../../../api/client.ts';
import type { GenerateFormData } from '../schema.ts';

/** A collection as listed by GET /admin/dictionary-collections (fields used here). */
interface CollectionOption {
  id: string;
  nameEn: string;
}

interface Props {
  form: UseFormReturn<GenerateFormData>;
  isPending: boolean;
  onGenerate: () => void;
}

/**
 * Renders the generate form fields and the Generate button.
 * @param props.form - The panel's react-hook-form instance (zod-validated, mode onChange)
 * @param props.isPending - A generate request is running; disables the button
 * @param props.onGenerate - Submits the form
 */
export function GenerateItemsForm({ form, isPending, onGenerate }: Props) {
  const {
    register,
    control,
    formState: { errors, isValid },
  } = form;

  const { data: collections = [], isLoading } = useQuery<CollectionOption[]>({
    queryKey: ['admin-dictionary-collections'],
    queryFn: async () => {
      const { data } = await apiClient.get('/admin/dictionary-collections');
      return data;
    },
  });

  return (
    <Box
      component="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onGenerate();
      }}
      sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
    >
      <TextField
        label="Prompt"
        multiline
        minRows={2}
        size="small"
        fullWidth
        {...register('prompt')}
        error={!!errors.prompt}
        helperText={errors.prompt?.message}
      />
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <TextField
          label="Amount"
          type="number"
          size="small"
          sx={{ width: 120 }}
          {...register('amount')}
          slotProps={{ htmlInput: { min: 1, max: 20, step: 1 } }}
          error={!!errors.amount}
          helperText={errors.amount?.message}
        />
        <Controller
          control={control}
          name="collectionIds"
          render={({ field }) => (
            <Autocomplete
              multiple
              size="small"
              sx={{ flex: 1, minWidth: 260 }}
              options={collections}
              loading={isLoading}
              getOptionLabel={(option) => option.nameEn}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              value={collections.filter((c) => field.value.includes(c.id))}
              onChange={(_event, value) => field.onChange(value.map((c) => c.id))}
              onBlur={field.onBlur}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Dictionary Collections"
                  placeholder="Optional"
                  error={!!errors.collectionIds}
                  helperText={errors.collectionIds?.message}
                />
              )}
            />
          )}
        />
      </Box>
      <Box>
        <Button
          type="submit"
          variant="contained"
          size="small"
          startIcon={isPending ? <CircularProgress size={14} /> : <AutoAwesome fontSize="small" />}
          disabled={!isValid || isPending}
        >
          Generate
        </Button>
      </Box>
    </Box>
  );
}
