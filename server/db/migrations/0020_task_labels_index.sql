-- Tickets are found by label (GET /api/v2/tasks?q=… and label filters): index the array,
-- like tasks_tags_gin.
CREATE INDEX IF NOT EXISTS tasks_labels_gin ON tasks USING gin (labels);
