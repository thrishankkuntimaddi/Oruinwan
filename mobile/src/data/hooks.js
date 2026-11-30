// Query hooks for the active workspace. Keys start with the entity name so
// invalidate('tasks') refreshes every workspace's task list.
import { useEffect, useMemo } from 'react';
import { api, useSession } from './session.js';
import { useQuery, getQueryData, setQueryData } from './query.js';
import { activePeople } from '../lib/standing.js';
import { setMentionNames } from '../../../platform/people/mentions.js';

const useWs = () => useSession((s) => s.workspaceId);

export function useChannels() {
  const ws = useWs();
  return useQuery(ws && `channels:${ws}`, () => api().channels(ws));
}
export function useDms() {
  const ws = useWs();
  return useQuery(ws && `dms:${ws}`, () => api().dms(ws));
}
/** Everyone, including people who left or were removed (names on what they wrote). */
export function useAllMembers() {
  const ws = useWs();
  const q = useQuery(ws && `members:${ws}`, () => api().members(ws), { staleMs: 5 * 60_000 });
  // Messages draw "@Full Name" as one mention once they know the workspace's usernames.
  useEffect(() => {
    if (q.data) setMentionNames(q.data.map((u) => u?.username));
  }, [q.data]);
  return q;
}
/** The people who can be messaged, mentioned and added: active members only. */
export function useMembers() {
  const q = useAllMembers();
  const data = useMemo(() => (q.data ? activePeople(q.data) : q.data), [q.data]);
  return { ...q, data };
}
/** id → user lookup for the active workspace (former members too), including the signed-in user. */
export function useDirectory() {
  const { data } = useAllMembers();
  const me = useSession((s) => s.user);
  return useMemo(() => {
    const map = Object.fromEntries((data || []).map((u) => [u.id, u]));
    if (me) map[me.id] = { ...map[me.id], ...me };
    return map;
  }, [data, me]);
}
/** Agents installed in this workspace: Oruinwan AI, Claude, ChatGPT… */
export function useAgents() {
  const ws = useWs();
  return useQuery(ws && `agents:${ws}`, () => api().agents?.(ws) ?? []);
}
/** Oruinwan AI plus the models this workspace connected (Claude, ChatGPT, Gemini, Grok). */
export function useAssistants() {
  const ws = useWs();
  return useQuery(ws && `assistants:${ws}`, () => api().assistants?.(ws) ?? []);
}
export const TASK_PAGE_SIZE = 200;
const MAX_TASK_REQUEST = 500;
// Not under the 'tasks' prefix, so invalidate('tasks') leaves it to the list's own fetch.
const pagingKey = (ws) => `taskpaging:${ws}`;
const NO_PAGING = { hasMore: false, nextCursor: null, total: null };

/**
 * The workspace's tasks, a page at a time: the first load is one page, a refresh keeps
 * as many as were loaded. `loadMoreTasks(ws)` adds the next page; `useTaskPaging()` says
 * whether there is one.
 */
export async function fetchTaskPages(ws) {
  const a = api();
  if (!a.tasksPage) return a.tasks(ws);
  const want = Math.max(TASK_PAGE_SIZE, (getQueryData(`tasks:${ws}`) || []).length);
  const collected = [];
  let page = { ...NO_PAGING };
  do {
    page = await a.tasksPage(ws, { cursor: page.nextCursor, limit: Math.min(want - collected.length, MAX_TASK_REQUEST) });
    collected.push(...page.tasks);
  } while (page.hasMore && collected.length < want);
  setQueryData(pagingKey(ws), { hasMore: page.hasMore, nextCursor: page.nextCursor, total: page.total });
  return collected;
}

const mergeById = (list, more) => {
  const seen = new Map((list || []).map((t, i) => [t.id, i]));
  const out = [...(list || [])];
  for (const t of more) {
    if (seen.has(t.id)) out[seen.get(t.id)] = t;
    else out.push(t);
  }
  return out;
};

export async function loadMoreTasks(ws) {
  const paging = getQueryData(pagingKey(ws)) || NO_PAGING;
  if (!ws || !paging.hasMore || !api().tasksPage) return 0;
  const page = await api().tasksPage(ws, { cursor: paging.nextCursor, limit: TASK_PAGE_SIZE });
  setQueryData(`tasks:${ws}`, (list) => mergeById(list, page.tasks));
  setQueryData(pagingKey(ws), { hasMore: page.hasMore, nextCursor: page.nextCursor, total: page.total });
  return page.tasks.length;
}

export function useTasks() {
  const ws = useWs();
  return useQuery(ws && `tasks:${ws}`, () => fetchTaskPages(ws));
}

/**
 * Search every task, not only the loaded pages: when some pages are still on the server,
 * tasks matching `text` are fetched and join the cached list (search screens filter it).
 */
export async function searchAllTasks(ws, text) {
  const q = String(text || '').trim();
  const paging = getQueryData(pagingKey(ws)) || NO_PAGING;
  if (!ws || q.length < 2 || !paging.hasMore || !api().tasksPage) return 0;
  const page = await api().tasksPage(ws, { q, limit: MAX_TASK_REQUEST });
  if (page.tasks.length) setQueryData(`tasks:${ws}`, (list) => mergeById(list, page.tasks));
  return page.tasks.length;
}

/** Runs searchAllTasks for a (debounced) search text. */
export function useSearchAllTasks(text) {
  const ws = useWs();
  const { data: paging } = useQuery(ws && pagingKey(ws), null, { enabled: false });
  const hasMore = Boolean(paging?.hasMore);
  useEffect(() => {
    if (!hasMore) return;
    searchAllTasks(ws, text).catch(() => {});
  }, [ws, text, hasMore]);
}

/** { hasMore, nextCursor, total } of the loaded task pages. */
export function useTaskPaging() {
  const ws = useWs();
  const { data } = useQuery(ws && pagingKey(ws), null, { enabled: false });
  return { ...NO_PAGING, ...(data || {}), ws };
}
export function useNotes() {
  const ws = useWs();
  return useQuery(ws && `notes:${ws}`, () => api().notes(ws));
}
export function useNotifications() {
  const ws = useWs();
  return useQuery(ws && `notifications:${ws}`, () => api().notifications(ws), { staleMs: 15_000 });
}
export function useKnowledge() {
  const ws = useWs();
  return useQuery(ws && `knowledge:${ws}`, () => api().knowledge(ws), { staleMs: 60_000 });
}
export function useFiles() {
  const ws = useWs();
  return useQuery(ws && `files:${ws}`, () => api().files(ws), { staleMs: 60_000 });
}
/** Files shared with the person: filters { kind, source, q, sort, limit } (features/files/filesUi.js). */
export function useSharedFiles({ kind = 'all', source = 'all', q = '', sort = 'newest', limit = 50 } = {}) {
  const ws = useWs();
  return useQuery(
    ws && `files:${ws}:shared:${kind}:${source}:${q}:${sort}:${limit}`,
    () => api().sharedFiles(ws, { kind, source, q, sort, limit }),
    { staleMs: 30_000 },
  );
}
export function useIntegrations() {
  const ws = useWs();
  return useQuery(ws && `integrations:${ws}`, () => api().integrations(ws), { staleMs: 60_000 });
}
export function useSessions() {
  return useQuery('sessions', () => api().sessions());
}

/** Total unread across channels (not muted) and DMs, plus mentions. */
export function useUnreadCounts() {
  const { data: channels } = useChannels();
  const { data: dms } = useDms();
  const { data: notifications } = useNotifications();
  return useMemo(() => {
    const ch = (channels || []).filter((c) => c.isMember && !c.muted);
    return {
      channels: ch.reduce((a, c) => a + (c.unread || 0), 0),
      mentions: ch.reduce((a, c) => a + (c.mentions || 0), 0),
      dms: (dms || []).reduce((a, d) => a + (d.unread || 0), 0),
      notifications: (notifications || []).filter((n) => !n.read).length,
    };
  }, [channels, dms, notifications]);
}
