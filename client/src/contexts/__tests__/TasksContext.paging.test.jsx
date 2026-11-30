// @vitest-environment jsdom
/**
 * Big workspaces: the task list opens with one page, "Load more" adds the next, and a
 * search asks the server so tasks that are not loaded yet are found too.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const get = vi.fn();
vi.mock('@services/api', () => ({ default: { get: (...a) => get(...a) } }));
// Stable values, like the real providers (a new function each render would reload forever).
const toast = { showToast: vi.fn() };
const auth = { user: { _id: 'me' } };
const sock = { socket: null };
const blocked = { ask: vi.fn(), dialog: null };
vi.mock('../ToastContext', () => ({ useToast: () => toast }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../SocketContext', () => ({ useSocket: () => sock }));
vi.mock('../../components/tasksComp/BlockedTaskDialog', () => ({ useBlockedPrompt: () => blocked }));

import { TasksProvider, useTasks, TASK_PAGE_SIZE } from '../TasksContext';

const row = (i) => ({ _id: `t${i}`, title: `Task ${i}`, status: 'todo', priority: 'medium', workspace: 'w1', assignedTo: [], createdBy: 'me' });
const ALL = Array.from({ length: 450 }, (_, i) => row(i));

let ctx;
function Probe() {
    ctx = useTasks();
    return <span data-testid="count">{ctx.tasks.length}</span>;
}

beforeEach(() => {
    get.mockReset();
    get.mockImplementation(async (url, { params }) => {
        if (params.q) return { data: { tasks: ALL.filter((t) => t.title === params.q), hasMore: false, nextCursor: null, total: 1 } };
        const start = params.cursor ? Number(params.cursor) : 0;
        const end = start + params.limit;
        return { data: { tasks: ALL.slice(start, end), hasMore: end < ALL.length, nextCursor: end < ALL.length ? String(end) : null, total: ALL.length } };
    });
});

const mount = () => render(<MemoryRouter initialEntries={['/workspace/w1/tasks']}><TasksProvider><Probe /></TasksProvider></MemoryRouter>);

describe('task pages (web)', () => {
    it('opens with one page and loads more on demand', async () => {
        mount();
        await waitFor(() => expect(screen.getByTestId('count').textContent).toBe(String(TASK_PAGE_SIZE)));
        expect(get.mock.calls[0][1].params).toMatchObject({ workspaceId: 'w1', limit: TASK_PAGE_SIZE });
        expect(ctx).toMatchObject({ hasMoreTasks: true, totalTasks: 450 });

        await act(() => ctx.loadMoreTasks());
        expect(screen.getByTestId('count').textContent).toBe('400');
        await act(() => ctx.loadMoreTasks());
        expect(screen.getByTestId('count').textContent).toBe('450');
        expect(ctx.hasMoreTasks).toBe(false);
    });

    it('a search finds a task that is not loaded yet', async () => {
        mount();
        await waitFor(() => expect(ctx.hasMoreTasks).toBe(true));
        expect(ctx.tasks.some((t) => t.title === 'Task 420')).toBe(false);
        await act(() => ctx.searchAllTasks({ q: 'Task 420' }));
        expect(ctx.tasks.some((t) => t.title === 'Task 420')).toBe(true);
    });

    it('a refresh keeps every page already loaded', async () => {
        mount();
        await waitFor(() => expect(ctx.hasMoreTasks).toBe(true));
        await act(() => ctx.loadMoreTasks());
        await act(() => ctx.refreshTasks());
        expect(screen.getByTestId('count').textContent).toBe('400');
    });
});
