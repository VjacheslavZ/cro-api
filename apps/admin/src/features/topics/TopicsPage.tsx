/**
 * @module TopicsPage
 * @description Admin page for managing exercise topics.
 * Two-tab layout: "Topics" (searchable table with edit/delete) and "Create/Edit Topic" (form).
 * Clicking Edit in the table switches to the form tab pre-populated with the selected topic.
 * The search text lives here, not in the table, because the table unmounts when the tab changes.
 * @usedBy AppRouter (/topics)
 */
import { useState } from 'react';
import { Box, Tab, Tabs, Typography } from '@mui/material';

import { TopicsTable } from './TopicsTable.tsx';
import { CreateTopicForm } from './CreateTopicForm.tsx';

/** Shape of an exercise topic as returned by GET /admin/topics. */
export interface TopicData {
  id: string;
  nameHr: string;
  nameRu: string;
  nameUk: string;
  nameEn: string;
  sortOrder: number;
  isActive: boolean;
  exerciseTypes: string[];
  rulesHtmlHr: string | null;
  rulesHtmlRu: string | null;
  rulesHtmlUk: string | null;
  rulesHtmlEn: string | null;
  createdAt: string;
}

/**
 * Renders the tabbed topics management page.
 * Switching back to the "Topics" tab resets the edit state and keeps the search text.
 */
export function TopicsPage() {
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState('');
  const [editingTopic, setEditingTopic] = useState<TopicData | null>(null);

  const handleEdit = (topic: TopicData) => {
    setEditingTopic(topic);
    setTab(1);
  };

  const handleFormDone = () => {
    setEditingTopic(null);
    setTab(0);
  };

  return (
    <Box>
      <Typography variant="h5" gutterBottom>
        Exercise Topics
      </Typography>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
        <Tabs
          value={tab}
          onChange={(_, v) => {
            setTab(v);
            if (v === 0) setEditingTopic(null);
          }}
        >
          <Tab label="Topics" />
          <Tab label={editingTopic ? 'Edit Topic' : 'Create Topic'} />
        </Tabs>
      </Box>
      {tab === 0 && <TopicsTable search={search} onSearchChange={setSearch} onEdit={handleEdit} />}
      {tab === 1 && <CreateTopicForm topic={editingTopic} onDone={handleFormDone} />}
    </Box>
  );
}
