// Planning in a big workspace: sprints and milestones show the server's counts and the timeline
// asks only for open tasks with a due date; nothing loads the workspace's whole task list.
import { expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { create } from 'zustand';

const me = { id: 'me', name: 'Me', username: 'me' };
const fake = {
  members: vi.fn(async () => [me]),
  sprints: vi.fn(async () => [{ id: 's1', name: 'Sprint 1', status: 'active', start: '2026-12-01', end: '2026-12-14', counts: { total: 40, done: 10 } }]),
  milestones: vi.fn(async () => [{ id: 'm1', name: 'Beta', status: 'in_progress', due: '2026-12-20', counts: { total: 8, done: 6 } }]),
  planningTasks: vi.fn(async () => [{ id: 't1', title: 'Ship beta', status: 'todo', priority: 'high', due: '2026-12-10', start: '2026-12-02', assigneeIds: [] }]),
};
const mockSession = create(() => ({ user: me, workspaceId: 'w1', server: 'https://api.example', workspaces: [{ id: 'w1', role: 'member' }] }));
vi.mock('../../data/session.js', () => ({ api: () => fake, useSession: mockSession, useWorkspace: () => ({ id: 'w1', name: 'Acme', role: 'member' }) }));

const { PlanningScreen } = await import('./PlanningScreen.jsx');
const { clearQueries } = await import('../../data/query.js');
const { useServerFlags } = await import('../../config/serverFlags.js');

beforeEach(() => {
  cleanup();
  clearQueries();
  vi.clearAllMocks();
  useServerFlags.getState().setFlags({ planning: true, designReviews: false });
});

it('sprints show the server count without loading tasks', async () => {
  render(<PlanningScreen initial="sprints" />);
  expect(await screen.findByText(/10\/40 done/)).toBeTruthy();
  expect(fake.planningTasks).not.toHaveBeenCalled();
});

it('milestones show the server count without loading tasks', async () => {
  render(<PlanningScreen initial="milestones" />);
  expect(await screen.findByText('6 of 8 tasks done')).toBeTruthy();
  expect(fake.planningTasks).not.toHaveBeenCalled();
});

it('the timeline asks only for open tasks with a due date', async () => {
  render(<PlanningScreen initial="timeline" />);
  expect(await screen.findByText('Ship beta')).toBeTruthy();
  await waitFor(() => expect(fake.planningTasks).toHaveBeenCalledWith('w1', { open: true, hasDue: true, limit: 500 }));
  expect(fake.planningTasks.mock.calls.every(([, opts]) => opts && opts.open && opts.hasDue)).toBe(true);
});
