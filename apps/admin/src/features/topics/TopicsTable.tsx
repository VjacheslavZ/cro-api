/**
 * @module TopicsTable
 * @description Table listing all exercise topics, with a client-side search by name.
 * Clicking a row navigates to the topic's exercise items. Edit opens the form tab in the parent.
 * Delete shows ConfirmDeleteDialog and calls DELETE /admin/topics/:id; the API refuses to delete
 * a topic that has items, and its message is shown.
 * Invalidates ['topics'] on delete success.
 * @usedBy TopicsPage
 */
import { useState } from 'react';
import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Stack,
} from '@mui/material';
import { Delete as DeleteIcon, Edit as EditIcon } from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import { apiClient } from '../../api/client';
import { QueryState } from '../../shared/components/QueryState';
import { ConfirmDeleteDialog } from '../../shared/components/ConfirmDeleteDialog';
import { ExerciseSearchField } from '../../shared/components/ExerciseSearchField';
import { filterBySearchText } from '../../shared/lib/filterBySearchText';
import type { TopicData } from './TopicsPage';

const TYPE_LABELS: Record<string, string> = {
  TYPE_THE_ANSWER: 'Type',
  FLASHCARDS: 'Flash',
  FILL_IN_BLANK: 'FIB',
};

function getAxiosErrorMessage(err: unknown): string {
  if (
    err &&
    typeof err === 'object' &&
    'response' in err &&
    (err as { response?: { data?: { message?: string } } }).response?.data?.message
  ) {
    return (err as { response: { data: { message: string } } }).response.data.message;
  }
  return 'An error occurred';
}

const getTopicNames = (topic: TopicData) => [
  topic.nameRu,
  topic.nameHr,
  topic.nameUk,
  topic.nameEn,
];

interface TopicsTabProps {
  search: string;
  onSearchChange: (search: string) => void;
  onEdit: (topic: TopicData) => void;
}

/**
 * Renders the search field and the topics table with row-click navigation and edit/delete actions.
 * @param props.search - Search text; kept by the parent, because this table unmounts with its tab
 * @param props.onSearchChange - Called with the new text on every change of the search field
 * @param props.onEdit - Called with the selected topic when the Edit icon is clicked;
 *   parent switches to the form tab pre-populated with this data
 */
export function TopicsTable({ search, onSearchChange, onEdit }: TopicsTabProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const {
    data: topics,
    isLoading,
    error,
  } = useQuery<TopicData[]>({
    queryKey: ['topics'],
    queryFn: async () => {
      const { data } = await apiClient.get('/admin/topics');
      return data;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/admin/topics/${id}`);
    },
    onSuccess: () => {
      setDeleteTargetId(null);
      queryClient.invalidateQueries({ queryKey: ['topics'] });
    },
    onError: (err: unknown) => {
      setDeleteTargetId(null);
      alert(getAxiosErrorMessage(err));
    },
  });

  const queryState = QueryState({ isLoading, error, errorMessage: 'Failed to load topics' });
  if (queryState) return queryState;

  const visibleTopics = filterBySearchText(topics, search, getTopicNames);

  return (
    <>
      <Box sx={{ mb: 2 }}>
        <ExerciseSearchField
          value={search}
          onChange={onSearchChange}
          placeholder="Search by name (RU, HR, UA, EN)…"
        />
      </Box>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Name (RU)</TableCell>
              <TableCell>Name (HR)</TableCell>
              <TableCell>Name (UA)</TableCell>
              <TableCell>Name (EN)</TableCell>
              <TableCell>Exercise Types</TableCell>
              <TableCell>Sort Order</TableCell>
              <TableCell>Active</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {search.trim() !== '' && visibleTopics.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} align="center">
                  No topics found
                </TableCell>
              </TableRow>
            )}
            {visibleTopics.map((topic) => (
              <TableRow
                key={topic.id}
                hover
                sx={{ cursor: 'pointer' }}
                onClick={() => navigate(`/topics/${topic.id}/items`)}
              >
                <TableCell>{topic.nameRu}</TableCell>
                <TableCell>{topic.nameHr}</TableCell>
                <TableCell>{topic.nameUk}</TableCell>
                <TableCell>{topic.nameEn}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.5}>
                    {topic.exerciseTypes.map((type) => (
                      <Chip
                        key={type}
                        label={TYPE_LABELS[type] || type}
                        size="small"
                        color="primary"
                        variant="outlined"
                      />
                    ))}
                  </Stack>
                </TableCell>
                <TableCell>{topic.sortOrder}</TableCell>
                <TableCell>
                  <Chip
                    label={topic.isActive ? 'Yes' : 'No'}
                    color={topic.isActive ? 'success' : 'default'}
                    size="small"
                  />
                </TableCell>
                <TableCell>
                  <IconButton
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(topic);
                    }}
                  >
                    <EditIcon />
                  </IconButton>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTargetId(topic.id);
                    }}
                    disabled={deleteMutation.isPending}
                  >
                    <DeleteIcon />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <ConfirmDeleteDialog
        open={deleteTargetId !== null}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (deleteTargetId) deleteMutation.mutate(deleteTargetId);
        }}
        isPending={deleteMutation.isPending}
        title="Delete Topic"
        message="Are you sure you want to delete this topic? This action cannot be undone."
      />
    </>
  );
}
