/**
 * @module CollectionsTable
 * @description Table listing all predefined dictionary collections with word counts, with a
 * client-side search by name.
 * Clicking a row navigates to CollectionWordsPage. Edit opens the form tab in the parent.
 * Delete shows ConfirmDeleteDialog and calls DELETE /admin/dictionary-collections/:id,
 * which cascades to remove all predefined words in that collection.
 * Invalidates ['admin-dictionary-collections'] on delete success.
 * @usedBy DictionaryCollectionsPage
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
  IconButton,
  Chip,
} from '@mui/material';
import { Delete as DeleteIcon, Edit as EditIcon } from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import { apiClient } from '../../api/client';
import { QueryState } from '../../shared/components/QueryState';
import { ConfirmDeleteDialog } from '../../shared/components/ConfirmDeleteDialog';
import { ExerciseSearchField } from '../../shared/components/ExerciseSearchField';
import { filterBySearchText } from '../../shared/lib/filterBySearchText';
import type { CollectionData } from './DictionaryCollectionsPage';

const getCollectionNames = (collection: CollectionData) => [
  collection.nameRu,
  collection.nameUk,
  collection.nameEn,
];

interface CollectionsTableProps {
  search: string;
  onSearchChange: (search: string) => void;
  onEdit: (collection: CollectionData) => void;
}

/**
 * Renders the search field and the collections table with row-click navigation and edit/delete
 * actions.
 * @param props.search - Search text; kept by the parent, because this table unmounts with its tab
 * @param props.onSearchChange - Called with the new text on every change of the search field
 * @param props.onEdit - Called with the selected collection when the Edit icon is clicked;
 *   parent switches to the form tab pre-populated with this data
 */
export function CollectionsTable({ search, onSearchChange, onEdit }: CollectionsTableProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const {
    data: collections,
    isLoading,
    error,
  } = useQuery<CollectionData[]>({
    queryKey: ['admin-dictionary-collections'],
    queryFn: async () => {
      const { data } = await apiClient.get('/admin/dictionary-collections');
      return data;
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/admin/dictionary-collections/${id}`);
    },
    onSuccess: () => {
      setDeleteTargetId(null);
      queryClient.invalidateQueries({ queryKey: ['admin-dictionary-collections'] });
    },
    onError: () => {
      setDeleteTargetId(null);
      alert('Failed to delete collection');
    },
  });

  const queryState = QueryState({ isLoading, error, errorMessage: 'Failed to load collections' });
  if (queryState) return queryState;

  const visibleCollections = filterBySearchText(collections, search, getCollectionNames);

  return (
    <>
      <Box sx={{ mb: 2 }}>
        <ExerciseSearchField
          value={search}
          onChange={onSearchChange}
          placeholder="Search by name (RU, UA, EN)…"
        />
      </Box>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Name (RU)</TableCell>
              <TableCell>Name (UA)</TableCell>
              <TableCell>Name (EN)</TableCell>
              <TableCell>Description</TableCell>
              <TableCell>Words</TableCell>
              <TableCell>Sort Order</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {search.trim() !== '' && visibleCollections.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} align="center">
                  No collections found
                </TableCell>
              </TableRow>
            )}
            {visibleCollections.map((collection) => (
              <TableRow
                key={collection.id}
                hover
                sx={{ cursor: 'pointer' }}
                onClick={() => navigate(`/dictionary-collections/${collection.id}/words`)}
              >
                <TableCell>{collection.nameRu}</TableCell>
                <TableCell>{collection.nameUk}</TableCell>
                <TableCell>{collection.nameEn}</TableCell>
                <TableCell>{collection.description ?? '-'}</TableCell>
                <TableCell>
                  <Chip label={collection.predefinedWordCount} size="small" color="primary" />
                </TableCell>
                <TableCell>{collection.sortOrder}</TableCell>
                <TableCell>
                  <IconButton
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEdit(collection);
                    }}
                  >
                    <EditIcon />
                  </IconButton>
                  <IconButton
                    size="small"
                    color="error"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteTargetId(collection.id);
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
        title="Delete Collection"
        message="Are you sure you want to delete this collection? All predefined words in it will be removed. This action cannot be undone."
      />
    </>
  );
}
