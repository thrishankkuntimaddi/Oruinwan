// @vitest-environment jsdom
/**
 * Sprint board in a big workspace: while only some tasks are loaded, a sprint's progress
 * comes from the server's counts, and picking a sprint fetches the rest of its tasks.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const showToast = vi.fn();
const searchAllTasks = vi.fn(async () => 0);
let hasMoreTasks = true;
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../contexts/TasksContext', () => ({ useTasks: () => ({ hasMoreTasks, searchAllTasks }) }));
vi.mock('@services/api', () => ({
    default: {
        get: vi.fn(() => Promise.resolve({ data: { sprints: [
            { _id: 's1', name: 'Sprint 1', status: 'active', taskCounts: { total: 40, done: 10 } },
        ] } })),
    },
}));

import SprintBoard, { sprintProgress } from '../SprintBoard';

const loaded = [
    { id: 't1', title: 'One', status: 'done', sprintId: 's1' },
    { id: 't2', title: 'Two', status: 'todo', sprintId: 's1' },
];

beforeEach(() => { vi.clearAllMocks(); hasMoreTasks = true; });

describe('sprintProgress', () => {
    const sprint = { _id: 's1', taskCounts: { total: 40, done: 10 } };
    it('uses the server counts while the list is partial', () => {
        expect(sprintProgress(sprint, loaded, true)).toEqual({ pct: 25, done: 10, total: 40 });
    });
    it('counts loaded tasks once everything is loaded', () => {
        expect(sprintProgress(sprint, loaded, false)).toEqual({ pct: 50, done: 1, total: 2 });
    });
});

describe('SprintBoard', () => {
    it('shows the true size of a sprint and fetches its tasks when picked', async () => {
        render(<SprintBoard tasks={loaded} workspaceId="w1" />);
        fireEvent.click(await screen.findByRole('button', { name: /All Tasks/ }));
        await screen.findByText('Sprint 1');
        expect(screen.getByText('10/40')).toBeTruthy();
        fireEvent.click(screen.getByText('Sprint 1'));
        await waitFor(() => expect(searchAllTasks).toHaveBeenCalledWith({ sprintId: 's1' }));
    });

    it('does not fetch when every task is already loaded', async () => {
        hasMoreTasks = false;
        render(<SprintBoard tasks={loaded} workspaceId="w1" />);
        fireEvent.click(await screen.findByRole('button', { name: /All Tasks/ }));
        fireEvent.click(await screen.findByText('Sprint 1'));
        expect(screen.getAllByText('One').length).toBeGreaterThan(0);
        expect(searchAllTasks).not.toHaveBeenCalled();
    });
});
