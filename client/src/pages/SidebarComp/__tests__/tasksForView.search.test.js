// @vitest-environment jsdom
/**
 * While searching, the open-task views keep every status: a search by key or title
 * finds a ticket even when it is done (found on the server or already loaded).
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@services/api', () => ({ default: { get: vi.fn() } }));

import { tasksForView } from '../MyTasks';

const t = (id, status, extra = {}) => ({ id, status, title: id, creator: { _id: 'me' }, assignees: [{ _id: 'me' }], ...extra });
const tasks = [t('open', 'todo'), t('done', 'done'), t('gone', 'cancelled'), t('bin', 'todo', { deleted: true })];

describe('tasksForView while searching', () => {
    it('without a search the open views leave done and cancelled out', () => {
        expect(tasksForView(tasks, 'all-tasks', 'me').map((x) => x.id)).toEqual(['open']);
    });
    it('with a search they keep every status (never the trash)', () => {
        expect(tasksForView(tasks, 'all-tasks', 'me', { anyStatus: true }).map((x) => x.id)).toEqual(['open', 'done', 'gone']);
    });
    it('Completed and Trash are unchanged', () => {
        expect(tasksForView(tasks, 'completed-tasks', 'me', { anyStatus: true }).map((x) => x.id)).toEqual(['done', 'gone']);
        expect(tasksForView(tasks, 'deleted-tasks', 'me', { anyStatus: true }).map((x) => x.id)).toEqual(['bin']);
    });
});
