// Live presence for the people list. A status change patches that one person in the cached
// members list; it used to refetch the whole list on every change anywhere in the company, so
// in a big company every phone downloaded every member each time someone went idle.

import { getQueryData, setQueryData } from './query.js';

/** Server status (active | away | idle | offline) -> the app's presence, keeping a chosen DND. */
export function nextPresence(current, status) {
  const s = String(status || '').toLowerCase();
  if (s === 'offline') return 'offline';
  if (current === 'dnd') return 'dnd';
  if (s === 'away' || s === 'idle') return 'away';
  if (s === 'active' || s === 'online') return 'active';
  return current;
}

/** Apply one `user-status-changed` to the members list of workspace `ws` (if loaded). */
export function applyPresence(ws, { userId, status } = {}) {
  if (!ws || !userId) return;
  const key = `members:${ws}`;
  const list = getQueryData(key);
  // Not loaded yet, or nothing to change: write nothing (a write marks the list fresh).
  if (!Array.isArray(list)) return;
  let changed = false;
  const next = list.map((m) => {
    if (String(m.id) !== String(userId)) return m;
    const presence = nextPresence(m.presence, status);
    if (presence === m.presence) return m;
    changed = true;
    return { ...m, presence };
  });
  if (changed) setQueryData(key, next);
}
