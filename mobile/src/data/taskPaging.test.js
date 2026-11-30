// Big workspaces: the task list loads a page at a time, a refresh keeps what was loaded,
// and "Load more" merges the next page by id.
import { vi, it, expect, beforeEach } from 'vitest';

const pages = new Map();
const tasksPage = vi.fn(async (ws, { cursor, limit }) => {
  const start = cursor ? Number(cursor) : 0;
  const all = pages.get(ws);
  const slice = all.slice(start, start + limit);
  const next = start + limit;
  return { tasks: slice, hasMore: next < all.length, nextCursor: next < all.length ? String(next) : null, total: all.length };
});
vi.mock('./session.js', () => ({
  api: () => ({ tasksPage, tasks: vi.fn() }),
  useSession: vi.fn(),
}));

const { fetchTaskPages, loadMoreTasks, TASK_PAGE_SIZE } = await import('./hooks.js');
const { getQueryData, setQueryData } = await import('./query.js');

const make = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, title: `T${i}` }));

beforeEach(() => {
  tasksPage.mockClear();
  pages.set('w1', make(450));
  setQueryData('tasks:w1', undefined);
  setQueryData('taskpaging:w1', undefined);
});

it('loads one page first, then the next on demand', async () => {
  const first = await fetchTaskPages('w1');
  expect(first).toHaveLength(TASK_PAGE_SIZE);
  expect(getQueryData('taskpaging:w1')).toMatchObject({ hasMore: true, total: 450 });
  setQueryData('tasks:w1', first);

  await loadMoreTasks('w1');
  expect(getQueryData('tasks:w1')).toHaveLength(400);
  await loadMoreTasks('w1');
  expect(getQueryData('tasks:w1')).toHaveLength(450);
  expect(getQueryData('taskpaging:w1').hasMore).toBe(false);
  expect(await loadMoreTasks('w1')).toBe(0); // nothing left
  expect(new Set(getQueryData('tasks:w1').map((t) => t.id)).size).toBe(450);
});

it('a refresh keeps as many tasks as were loaded', async () => {
  setQueryData('tasks:w1', make(400));
  const refreshed = await fetchTaskPages('w1');
  expect(refreshed).toHaveLength(400);
});
