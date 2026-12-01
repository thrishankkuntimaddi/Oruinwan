// The sprint board loads only that sprint's tasks, and "Add tasks" searches the server, so a
// sprint opens fast however many tasks the workspace has.
import { expect, it, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { create } from 'zustand';

const me = { id: 'me', name: 'Me', username: 'me' };
const task = (id, over = {}) => ({ id, title: id, status: 'todo', priority: 'medium', assigneeIds: [], sprintId: null, parentId: null, type: 'task', ...over });
const fake = {
  members: vi.fn(async () => [me]),
  sprints: vi.fn(async () => [{ id: 's1', name: 'Sprint 1', status: 'active', start: '2026-12-01', end: '2026-12-14', goal: '' }]),
  planningTasks: vi.fn(async (ws, opts = {}) => {
    if (opts.sprintId) return [task('In sprint', { sprintId: 's1' })];
    return [task('Login bug'), task('Logout bug'), task('Shipped', { status: 'done' })].filter((t) => !opts.q || t.title.toLowerCase().includes(opts.q.toLowerCase()));
  }),
  setTaskPlanning: vi.fn(async () => ({})),
};
const mockSession = create(() => ({ user: me, workspaceId: 'w1', server: 'https://api.example', workspaces: [{ id: 'w1', role: 'member' }] }));
vi.mock('../../data/session.js', () => ({ api: () => fake, useSession: mockSession, useWorkspace: () => ({ id: 'w1', name: 'Acme', role: 'member' }) }));

const { SprintScreen } = await import('./PlanningScreen.jsx');
const { clearQueries } = await import('../../data/query.js');

beforeEach(() => {
  cleanup();
  clearQueries();
  vi.clearAllMocks();
});

it('the board asks the server for this sprint only', async () => {
  render(<SprintScreen id="s1" />);
  expect(await screen.findByText('In sprint')).toBeTruthy();
  expect(fake.planningTasks).toHaveBeenCalledWith('w1', { sprintId: 's1' });
  expect(fake.planningTasks.mock.calls.every(([, opts]) => opts && opts.sprintId)).toBe(true);
});

it('adding searches the server as you type and adds the picked task', async () => {
  render(<SprintScreen id="s1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Add tasks to this sprint' }));
  // Open tasks only: the done one is not offered.
  expect(await screen.findByText('Login bug')).toBeTruthy();
  expect(screen.queryByText('Shipped')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Find a task'), { target: { value: 'login' } });
  await waitFor(() => expect(fake.planningTasks).toHaveBeenCalledWith('w1', { q: 'login', limit: 200 }));
  await waitFor(() => expect(screen.queryByText('Logout bug')).toBeNull());
  fireEvent.click(screen.getByText('Login bug'));
  await waitFor(() => expect(fake.setTaskPlanning).toHaveBeenCalledWith('Login bug', { sprintId: 's1' }));
});
