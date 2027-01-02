/**
 * @module BuildSentenceTab
 * @description Tab for managing Build Sentence items within a topic. Items fetched from
 * GET /admin/topics/:id/build-sentence-items. saveMutation handles add (POST) and edit (PATCH).
 * Each item stores the Croatian sentence split into words with per-word distractors.
 * "Generate items" toggles GenerateItemsPanel (LLM batch generation with preview and batch save).
 * A failed first load replaces the tab with an error; a failed refetch keeps the tab and the
 * loaded rows, and shows the error above the table.
 * @usedBy ExercisePage
 */
import { useCallback, useState } from 'react';
import { Alert, Box, Button } from '@mui/material';
import { Add as AddIcon, AutoAwesome as AutoAwesomeIcon } from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '../../../api/client.ts';
import { QueryState } from '../../../shared/components/QueryState';
import { ExerciseSearchField } from '../../../shared/components/ExerciseSearchField.tsx';
import { useExerciseSearch } from '../../../shared/hooks/useExerciseSearch.ts';
import { useTablePagination } from '../../../shared/hooks/useTablePagination.tsx';
import {
  AddBuildSentenceItem,
  type BuildSentenceFormData,
  type BuildSentenceItemData,
} from './AddBuildSentenceItem/AddBuildSentenceItem.tsx';
import { ContentTable } from './ContentTable.tsx';
import { GenerateItemsPanel } from './GenerateItems/GenerateItemsPanel.tsx';

const LOAD_ERROR_MESSAGE = 'Failed to load items';

const getBuildSentenceSearchText = (item: BuildSentenceItemData) => [
  item.words
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((w) => w.wordHr)
    .join(' '),
  item.translationRu,
  item.translationUk,
  item.translationEn,
];

export function BuildSentenceTab({ topicId }: { topicId: string }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<BuildSentenceItemData | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showGenerate, setShowGenerate] = useState(false);

  const {
    data: items,
    isLoading,
    error,
  } = useQuery<BuildSentenceItemData[]>({
    queryKey: ['build-sentence-items', topicId],
    queryFn: async () => {
      const { data } = await apiClient.get(`/admin/topics/${topicId}/build-sentence-items`);
      return data;
    },
  });

  const getSearchText = useCallback(getBuildSentenceSearchText, []);
  const { search, setSearch, filteredItems } = useExerciseSearch(items, getSearchText);
  const { paginatedItems, Pagination } = useTablePagination(filteredItems);

  const saveMutation = useMutation({
    mutationFn: async (data: BuildSentenceFormData) => {
      const payload = {
        translationRu: data.translationRu,
        translationUk: data.translationUk,
        translationEn: data.translationEn,
        sortOrder: data.sortOrder,
        words: data.words,
      };
      if (editing) {
        await apiClient.patch(`/admin/build-sentence-items/${editing.id}`, {});
      } else {
        await apiClient.post('/admin/build-sentence-items', { ...payload, topicId });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['build-sentence-items', topicId] });
      if (editing) {
        setEditing(null);
        setShowForm(false);
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/admin/build-sentence-items/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['build-sentence-items', topicId] });
    },
  });

  const queryState = QueryState({
    isLoading,
    error: items ? null : error,
    errorMessage: LOAD_ERROR_MESSAGE,
  });
  if (queryState) return queryState;

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 2, mb: 2, alignItems: 'center' }}>
        <Button
          startIcon={<AddIcon />}
          variant="outlined"
          onClick={() => {
            setEditing(null);
            setShowForm(!showForm);
          }}
        >
          {showForm ? 'Cancel' : 'Add Item'}
        </Button>
        <Button
          startIcon={<AutoAwesomeIcon />}
          variant="outlined"
          onClick={() => setShowGenerate((open) => !open)}
        >
          {showGenerate ? 'Close generator' : 'Generate items'}
        </Button>
        <ExerciseSearchField
          value={search}
          onChange={setSearch}
          placeholder="Search by sentence (HR, RU, UK, EN)…"
        />
      </Box>

      {showGenerate && <GenerateItemsPanel topicId={topicId} />}

      {showForm && (
        <AddBuildSentenceItem
          topicId={topicId}
          editing={editing}
          isPending={saveMutation.isPending}
          onSubmit={(d) => saveMutation.mutateAsync(d)}
        />
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {LOAD_ERROR_MESSAGE}
        </Alert>
      )}

      <ContentTable
        items={paginatedItems}
        onEdit={(item) => {
          setEditing(item);
          setShowForm(true);
        }}
        onDelete={(id) => deleteMutation.mutate(id)}
        isDeletePending={deleteMutation.isPending}
        Pagination={Pagination}
      />
    </Box>
  );
}
