import { useEffect, useMemo, useRef, useState } from 'react';
import { takeWidgetIntent, useWidgetIntent } from '../widgets/widgetLinks.js';
import {
  ChevronDown, Link2, LayoutGrid, List, Plus, Search, SquareCheckBig, ArrowUpDown, Trash2, CalendarDays, Flag, UserRound, FolderKanban, Hash, Clock, Sparkles, Pencil, CalendarRange, LayoutTemplate, Tag, Shapes, KeyRound,
} from 'lucide-react';
import { TabHeader } from '../../app/TabHeader.jsx';
import { nav } from '../../app/nav.js';
import { api, useSession } from '../../data/session.js';
import { loadMoreTasks, useChannels, useDirectory, useTaskPaging, useTasks } from '../../data/hooks.js';
import { invalidate, setQueryData, useQuery } from '../../data/query.js';
import { PRIORITY_META, STATUS_META, TASK_PRIORITIES, TASK_TRANSITIONS, TASK_TYPES, TASK_TYPE_META } from '../../data/constants.js';
import { labelsText, parseLabels } from './labels.js';
import { prefs } from '../../native/storage.js';
import { Body, Header, Screen } from '../../ui/Screen.jsx';
import { Button, Fab, IconButton } from '../../ui/Button.jsx';
import { Field } from '../../ui/Controls.jsx';
import { ActionSheet, Dialog, Sheet } from '../../ui/Overlay.jsx';
import { EmptyState, SkeletonRows } from '../../ui/Feedback.jsx';
import { Row, RowGroup, Section } from '../../ui/List.jsx';
import { Avatar } from '../../ui/Avatar.jsx';
import { Icon } from '../../ui/Icon.jsx';
import { Markdown } from '../../ui/Markdown.jsx';
import { cx } from '../../ui/cx.js';
import { dueLabel, shortAgo } from '../../lib/time.js';
import { toast } from '../../lib/bus.js';
import { useFlag } from '../../config/flags.js';
import { TaskRow, StatusIcon } from './TaskRow.jsx';
import { TaskExtras } from './TaskExtras.jsx';
import { TaskDiscussionSection } from './TaskDiscussion.jsx';
import { TaskSourceRow } from './TaskSource.jsx';
import { BlockersSheet } from './BlockersSheet.jsx';
import { blockersOf } from '../../data/live/adapter.work.js';
import { TemplatePickerSheet } from './PlanningScreen.jsx';
import { TaskEditorSheet, PeoplePicker, toDateInput, fromDateInput } from './TaskEditorSheet.jsx';
import { askAiAbout } from '../ai/aiUi.js';
import { copyText, tap as tapHaptic } from '../../native/index.js';
import { useWebUrl } from '../../data/live/webUrl.js';
import { itemLink } from '../../lib/shareContent.js';

// The same views, in the same order and words, as the web's Tasks panel.
export const VIEWS = [
  { value: 'mine', label: 'My tasks' },
  { value: 'incoming', label: 'Incoming' },
  { value: 'given', label: 'Given' },
  { value: 'all', label: 'All tasks' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Completed' },
  { value: 'trash', label: 'Trash' },
];

/** Trashed tasks: restore them, or delete them for good. */
function TrashView() {
  const ws = useSession((s) => s.workspaceId);
  const { data, loading } = useQuery(ws && `tasks.trash:${ws}`, () => api().trashedTasks(ws));
  const [menu, setMenu] = useState(null);
  const [purge, setPurge] = useState(null);
  const restore = async (t) => {
    try {
      await api().restoreTask(t.id);
      invalidate('tasks');
      toast('Task restored');
    } catch (err) {
      toast(err.message || 'Could not restore the task', 'danger');
    }
  };
  if (loading && !data) return <SkeletonRows count={4} avatar={false} />;
  if (!data?.length) return <EmptyState icon={Trash2} title="Trash is empty" body="Tasks you delete appear here so you can restore them." />;
  return (
    <>
      <RowGroup className="mt-3">
        {data.map((t) => (
          <Row
            key={t.id}
            leading={<StatusIcon status={t.status} size={18} />}
            title={t.title}
            subtitle={[t.issueKey, t.deletedAt && `Deleted ${shortAgo(t.deletedAt)}`].filter(Boolean).join(' · ')}
            onClick={() => setMenu(t)}
            trailing={<span className="text-[13px] font-medium text-accent-ink">Restore</span>}
          />
        ))}
      </RowGroup>
      <ActionSheet
        open={Boolean(menu)}
        onClose={() => setMenu(null)}
        title={menu?.title}
        actions={[
          { label: 'Restore', onSelect: () => restore(menu) },
          { label: 'Delete forever', danger: true, onSelect: () => setPurge(menu) },
        ]}
      />
      <Dialog
        open={Boolean(purge)}
        onClose={() => setPurge(null)}
        title="Delete this task for good?"
        body="It can't be restored afterwards."
        confirmLabel="Delete forever"
        danger
        onConfirm={async () => {
          const t = purge;
          setPurge(null);
          try {
            await api().purgeTask(t.id);
            invalidate('tasks');
            toast('Task deleted');
          } catch (err) {
            toast(err.message || 'Could not delete the task', 'danger');
          }
        }}
      />
    </>
  );
}

const OPEN_ORDER = ['in_progress', 'review', 'blocked', 'todo', 'backlog'];
const SORTS = {
  due: { label: 'Due date', fn: (a, b) => (a.due || '9').localeCompare(b.due || '9') },
  priority: { label: 'Priority', fn: (a, b) => TASK_PRIORITIES.indexOf(b.priority) - TASK_PRIORITIES.indexOf(a.priority) },
  newest: { label: 'Recently updated', fn: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') },
  title: { label: 'A–Z', fn: (a, b) => a.title.localeCompare(b.title) },
};

/** Tasks whose title, key or description contain every word of the query. */
export function searchTasks(tasks, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tasks;
  return tasks.filter((t) => {
    const hay = `${t.title || ''} ${t.issueKey || ''} ${t.description || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** The tasks a view shows. "My tasks" is the web's: ones I created that are assigned to me. */
export function filterView(tasks, view, me) {
  const open = (t) => !['done', 'cancelled'].includes(t.status);
  switch (view) {
    case 'mine':
      return tasks.filter((t) => open(t) && t.createdBy === me && t.assigneeIds.includes(me));
    case 'incoming':
      return tasks.filter((t) => open(t) && t.assigneeIds.includes(me) && t.createdBy !== me);
    case 'given':
      return tasks.filter((t) => open(t) && t.createdBy === me && t.assigneeIds.some((id) => id !== me));
    case 'blocked':
      return tasks.filter((t) => t.status === 'blocked');
    case 'done':
      return tasks.filter((t) => !open(t));
    default:
      return tasks.filter(open);
  }
}

/** Moves a task to another status, with Undo in the toast. */
export async function moveTask(task, status) {
  if (task.status === status) return;
  const from = task.status;
  const ws = useSession.getState().workspaceId;
  const apply = (st) => setQueryData(`tasks:${ws}`, (list) => list?.map((t) => (t.id === task.id ? { ...t, status: st } : t)));
  apply(status);
  try {
    await api().updateTask(task.id, { status });
    toast(`Moved to ${STATUS_META[status]?.label || status}`, 'neutral', {
      action: {
        label: 'Undo',
        onPress: async () => {
          apply(from);
          try {
            await api().updateTask(task.id, { status: from });
          } catch (err) {
            toast(err.message || 'Could not undo', 'danger');
          } finally {
            invalidate('tasks');
          }
        },
      },
    });
  } catch (err) {
    apply(from);
    toast(err.message || 'Could not move the task', 'danger');
  } finally {
    invalidate('tasks');
  }
}

/**
 * Board: one column per status. Press and hold a card, then drag it to another column
 * (mouse: just drag). Dropping moves the task; the toast offers Undo.
 */
function Board({ tasks, directory }) {
  const columns = OPEN_ORDER.map((s) => ({ status: s, items: tasks.filter((t) => t.status === s) }));
  const [drag, setDrag] = useState(null); // { task, x, y, over }
  const scroller = useRef(null);
  const press = useRef(null);
  const justDragged = useRef(false);

  const columnAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('[data-status]')?.dataset.status || null;

  useEffect(() => {
    if (!drag) return undefined;
    const move = (e) => {
      e.preventDefault?.();
      const p = e.touches ? e.touches[0] : e;
      setDrag((d) => d && { ...d, x: p.clientX, y: p.clientY, over: columnAt(p.clientX, p.clientY) });
      // Near the edges, scroll the board sideways.
      const el = scroller.current;
      if (el) {
        const r = el.getBoundingClientRect();
        if (p.clientX > r.right - 40) el.scrollBy({ left: 18 });
        else if (p.clientX < r.left + 40) el.scrollBy({ left: -18 });
      }
    };
    const up = () => {
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 350);
      setDrag((d) => {
        if (d?.over && d.over !== d.task.status) moveTask(d.task, d.over);
        return null;
      });
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('touchend', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('touchend', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [Boolean(drag)]); // eslint-disable-line react-hooks/exhaustive-deps

  const startPress = (task) => (e) => {
    const start = { x: e.clientX, y: e.clientY };
    const begin = () => {
      tapHaptic('medium');
      setDrag({ task, x: start.x, y: start.y, over: task.status });
    };
    clearTimeout(press.current?.timer);
    press.current = { start, timer: e.pointerType === 'mouse' ? null : setTimeout(begin, 320), begin, mouse: e.pointerType === 'mouse' };
  };
  const pressMove = (e) => {
    const p = press.current;
    if (!p) return;
    const dist = Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y);
    if (p.mouse && dist > 6) {
      press.current = null;
      p.begin();
    } else if (!p.mouse && dist > 10) {
      clearTimeout(p.timer);
      press.current = null;
    }
  };
  const pressEnd = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };

  return (
    <>
      <div
        ref={scroller}
        className={cx('no-scrollbar flex scroll-px-4 gap-3 overflow-x-auto px-4 pt-2 pb-4', !drag && 'snap-x snap-mandatory')}
        data-testid="task-board"
      >
        {columns.map((col) => (
          <section
            key={col.status}
            data-status={col.status}
            className={cx(
              'flex w-[82%] max-w-80 shrink-0 snap-center flex-col rounded-card border bg-surface transition-colors',
              drag && drag.over === col.status && drag.task.status !== col.status ? 'border-accent-ink/50 bg-accent-ink/10' : 'border-line-soft',
            )}
          >
            <header className="flex items-center gap-2 border-b border-line-soft px-3.5 py-3">
              <StatusIcon status={col.status} size={16} />
              <h3 className="flex-1 text-[14px] font-semibold">{STATUS_META[col.status].label}</h3>
              <span className="text-xs text-text-3 tabular-nums">{col.items.length}</span>
            </header>
            <div className="min-h-16 divide-y divide-line-soft">
              {col.items.length ? (
                col.items.map((t) => (
                  <div
                    key={t.id}
                    onPointerDown={startPress(t)}
                    onPointerMove={pressMove}
                    onPointerUp={pressEnd}
                    onPointerCancel={pressEnd}
                    onContextMenu={(e) => e.preventDefault()}
                    onClickCapture={(e) => {
                      // The release that ends a drag must not also open the task.
                      if (justDragged.current) {
                        e.preventDefault();
                        e.stopPropagation();
                      }
                    }}
                    className={cx('select-none', drag?.task.id === t.id && 'opacity-40')}
                    data-testid={`board-card-${t.id}`}
                  >
                    <TaskRow task={t} directory={directory} compact />
                  </div>
                ))
              ) : (
                <p className="px-4 py-6 text-center text-xs text-text-3">{drag ? 'Drop here' : 'Nothing here'}</p>
              )}
            </div>
          </section>
        ))}
      </div>
      {drag && (
        <div
          className="pointer-events-none fixed z-50 w-64 -translate-x-1/2 -translate-y-1/2 rotate-2 rounded-card border border-accent-ink/50 bg-surface px-3.5 py-2.5 text-[14px] font-medium shadow-2xl"
          style={{ left: drag.x, top: drag.y }}
          aria-hidden
        >
          {drag.task.title}
          {drag.over && drag.over !== drag.task.status && <span className="mt-0.5 block text-[12px] text-accent-ink">Move to {STATUS_META[drag.over]?.label}</span>}
        </div>
      )}
      {!drag && <p className="px-4 pb-2 text-center text-[12px] text-text-3">Press and hold a card, then drag it to another column.</p>}
    </>
  );
}

/** Big workspaces load their tasks a page at a time: this adds the next page. */
function MoreTasks({ loaded }) {
  const paging = useTaskPaging();
  const [busy, setBusy] = useState(false);
  if (!paging.hasMore) return null;
  const more = async () => {
    setBusy(true);
    try {
      await loadMoreTasks(paging.ws);
    } catch {
      toast("Couldn't load more tasks");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-5" data-testid="tasks-more">
      <p className="text-[13px] text-text-3" role="status">
        {paging.total != null ? `${loaded} of ${paging.total} tasks loaded` : `${loaded} tasks loaded`}
      </p>
      <Button variant="secondary" onClick={more} disabled={busy}>{busy ? 'Loading…' : 'Load more'}</Button>
    </div>
  );
}

export function TasksScreen() {
  const me = useSession((s) => s.user?.id);
  const { data, loading } = useTasks();
  const directory = useDirectory();
  // All tasks by default; the last view picked is remembered.
  const [view, setView] = useState(() => prefs.get('tasks.view', 'all'));
  const [layout, setLayout] = useState(() => prefs.get('tasks.layout', 'list'));
  const [sort, setSort] = useState(() => prefs.get('tasks.sort', 'due'));
  const [sortSheet, setSortSheet] = useState(false);
  const [create, setCreate] = useState(false);
  const [newMenu, setNewMenu] = useState(false);
  // "New task" on the home-screen widget opens the same menu as the + button.
  useEffect(() => {
    const check = () => takeWidgetIntent('new-task') && setNewMenu(true);
    check();
    return useWidgetIntent.subscribe(check);
  }, []);
  const [fromTemplate, setFromTemplate] = useState(false);
  const [viewSheet, setViewSheet] = useState(false);
  // Searching is the header's search (it lists tasks first on this tab).
  const query = '';

  const tasks = useMemo(() => filterView(data || [], view, me).sort(SORTS[sort].fn), [data, view, me, sort]);
  const viewCounts = useMemo(() => Object.fromEntries(VIEWS.map((v) => [v.value, v.value === 'trash' ? null : filterView(data || [], v.value, me).length])), [data, me]);
  const groups = useMemo(() => {
    const order = view === 'done' ? ['done', 'cancelled'] : OPEN_ORDER;
    return order.map((s) => ({ status: s, items: tasks.filter((t) => t.status === s) })).filter((g) => g.items.length);
  }, [tasks, view]);

  const pick = (key, value, setter) => {
    prefs.set(key, value);
    setter(value);
  };

  return (
    <Screen>
      <TabHeader title="Tasks">
        {
          <div className="flex items-center gap-2 pr-2 pb-3 pl-4">
            <button
              type="button"
              onClick={() => setViewSheet(true)}
              className="pressable flex h-9 min-w-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[14px] font-semibold"
              aria-haspopup="dialog"
              data-testid="task-view"
            >
              <span className="truncate">{VIEWS.find((v) => v.value === view)?.label || 'All tasks'}</span>
              <span className="text-[12px] font-medium text-text-3 tabular-nums">{view === 'trash' ? '' : viewCounts[view] ?? ''}</span>
              <Icon as={ChevronDown} size={15} className="shrink-0 text-text-2" />
            </button>
            <span className="flex-1" />
            <div className="flex shrink-0 items-center">
              <IconButton icon={ArrowUpDown} label={`Sort: ${SORTS[sort].label}`} size="sm" onClick={() => setSortSheet(true)} />
              <IconButton icon={CalendarRange} label="Planning: timeline, workload, time report, templates" size="sm" onClick={() => nav.push('planning')} />
              <IconButton
                icon={layout === 'list' ? LayoutGrid : List}
                label={layout === 'list' ? 'Show board' : 'Show list'}
                size="sm"
                onClick={() => pick('tasks.layout', layout === 'list' ? 'board' : 'list', setLayout)}
              />
            </div>
          </div>
        }
      </TabHeader>
      <Body tab="tasks" onRefresh={() => invalidate('tasks')}>
        {view === 'trash' ? (
          <TrashView />
        ) : loading ? (
          <SkeletonRows count={7} avatar={false} />
        ) : !tasks.length && query.trim() ? (
          <EmptyState icon={Search} title="No tasks match" body="Try another word, or look in a different view." />
        ) : !tasks.length ? (
          <EmptyState
            icon={SquareCheckBig}
            title={view === 'done' ? 'Nothing completed yet' : 'No tasks here'}
            body={view === 'given' ? 'Tasks you assign to others show up here.' : 'Create a task to start tracking work.'}
            action={view !== 'done' ? { label: 'New task', icon: Plus, onClick: () => setCreate(true) } : null}
          />
        ) : layout === 'board' && view !== 'done' ? (
          <Board tasks={tasks} directory={directory} />
        ) : (
          groups.map((g) => (
            <section key={g.status} className="mt-3">
              <h2 className="flex items-center gap-2 px-4 pb-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-text-2">
                <StatusIcon status={g.status} size={14} />
                {STATUS_META[g.status].label}
                <span className="font-normal text-text-3">{g.items.length}</span>
              </h2>
              <div className="mx-4 overflow-hidden rounded-card glass-tile divide-y divide-line-soft">
                {g.items.map((t) => (
                  <TaskRow key={t.id} task={t} directory={directory} />
                ))}
              </div>
            </section>
          ))
        )}
        {view !== 'trash' && !loading && <MoreTasks loaded={(data || []).length} />}
      </Body>
      <Fab compact icon={Plus} label="New task" onClick={() => setNewMenu(true)} />
      <ActionSheet
        open={viewSheet}
        onClose={() => setViewSheet(false)}
        title="Show"
        actions={VIEWS.map((v) => ({
          label: `${v.label}${v.value === view ? '  ✓' : ''}`,
          hint: viewCounts[v.value] != null ? `${viewCounts[v.value]} ${viewCounts[v.value] === 1 ? 'task' : 'tasks'}` : 'Deleted tasks you can restore',
          onSelect: () => pick('tasks.view', v.value, setView),
        }))}
      />
      <ActionSheet
        open={sortSheet}
        onClose={() => setSortSheet(false)}
        title="Sort by"
        actions={Object.entries(SORTS).map(([k, s]) => ({
          label: `${s.label}${k === sort ? '  ✓' : ''}`,
          onSelect: () => pick('tasks.sort', k, setSort),
        }))}
      />
      <TaskEditorSheet open={create} onClose={() => setCreate(false)} />
      <ActionSheet
        open={newMenu}
        onClose={() => setNewMenu(false)}
        title="New task"
        actions={[
          { icon: Plus, label: 'Blank task', onSelect: () => setCreate(true) },
          { icon: LayoutTemplate, label: 'From a template', hint: 'Title, details and subtasks filled in', onSelect: () => setFromTemplate(true) },
        ]}
      />
      <TemplatePickerSheet open={fromTemplate} onClose={() => setFromTemplate(false)} />
    </Screen>
  );
}

function BlockedReasonDialog({ open, onClose, onConfirm }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="What's blocking it?"
      body="Blocked tasks need a reason so the team knows what to unblock."
      confirmLabel="Mark blocked"
      onConfirm={() => reason.trim() && onConfirm(reason.trim())}
    >
      <Field className="mt-4" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Waiting on design review" autoFocus />
    </Dialog>
  );
}

function EditTextSheet({ open, onClose, title, value, multiline, onSave }) {
  const [text, setText] = useState(value);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <Button
          block
          onClick={() => {
            onSave(text);
            onClose();
          }}
        >
          Save
        </Button>
      }
    >
      <div className="px-5 pb-4">
        <Field multiline={multiline} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </div>
    </Sheet>
  );
}

export function TaskScreen({ id }) {
  const ws = useSession((s) => s.workspaceId);
  const taskLinkBase = useWebUrl(useSession((s) => s.server));
  const directory = useDirectory();
  const { data: channels } = useChannels();
  const aiOn = useFlag('ai');
  const cached = (useTasks().data || []).find((t) => t.id === id);
  const { data: fetched, loading } = useQuery(`task:${id}`, () => api().task(id));
  const task = fetched || cached;
  const [blockedAsk, setBlockedAsk] = useState(false);
  const [prioritySheet, setPrioritySheet] = useState(false);
  const [typeSheet, setTypeSheet] = useState(false);
  const [editLabels, setEditLabels] = useState(false);
  const [people, setPeople] = useState(false);
  const [editTitle, setEditTitle] = useState(false);
  const [editDesc, setEditDesc] = useState(false);
  const [trash, setTrash] = useState(false);
  const [blocked, setBlocked] = useState(null); // { blockers, retry }

  if (!task) {
    return (
      <Screen>
        <Header title="Task" />
        {loading ? <SkeletonRows count={5} avatar={false} /> : <EmptyState icon={SquareCheckBig} title="Task not found" body="It may have been deleted." />}
      </Screen>
    );
  }

  const update = async (patch, message, { ignoreBlockers = false } = {}) => {
    const before = task;
    const optimistic = { ...task, ...patch };
    setQueryData(`task:${id}`, optimistic);
    setQueryData(`tasks:${ws}`, (list) => list?.map((t) => (t.id === id ? optimistic : t)));
    try {
      const saved = await api().updateTask(id, ignoreBlockers ? { ...patch, ignoreBlockers: true } : patch);
      setQueryData(`task:${id}`, saved);
      invalidate('tasks', 'planning', `taskplan:${id}`);
      if (message) toast(message, 'success');
    } catch (err) {
      const blockers = blockersOf(err);
      if (blockers) {
        // Open blockers: put the task back and ask before completing it anyway.
        setQueryData(`task:${id}`, before);
        setQueryData(`tasks:${ws}`, (list) => list?.map((t) => (t.id === id ? before : t)));
        setBlocked({ blockers, retry: () => update(patch, message, { ignoreBlockers: true }) });
        return;
      }
      toast(err.message || 'Could not update the task', 'danger');
      invalidate('tasks', `task:${id}`);
    }
  };

  const move = (status) => {
    if (status === 'blocked') return setBlockedAsk(true);
    update({ status, blockedReason: null }, `Moved to ${STATUS_META[status].label}`);
  };

  const due = dueLabel(task.due);
  const assignees = task.assigneeIds.map((a) => directory[a]).filter(Boolean);
  const channel = (channels || []).find((c) => c.id === task.channelId);
  const reporter = directory[task.createdBy];

  return (
    <Screen>
      <Header
        title=""
        actions={
          <>
            {taskLinkBase && (
              <IconButton
                icon={Link2}
                label="Copy link to this task"
                onClick={async () => ((await copyText(itemLink({ base: taskLinkBase, workspaceId: ws, kind: 'task', id }))) ? toast('Link copied') : toast("Couldn't copy", 'danger'))}
              />
            )}
            <IconButton icon={Trash2} label="Move to trash" onClick={() => setTrash(true)} />
          </>
        }
      />
      <Body>
        <div className="px-4">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
            style={{ borderColor: `${STATUS_META[task.status].color}55`, color: STATUS_META[task.status].color }}
          >
            <StatusIcon status={task.status} size={13} />
            {STATUS_META[task.status].label}
          </span>
          <button type="button" onClick={() => setEditTitle(true)} className="mt-2 block w-full text-left">
            <h1 className="text-[22px] font-bold leading-snug tracking-tight">{task.title}</h1>
          </button>
          {task.status === 'blocked' && task.blockedReason && (
            <p className="mt-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">Blocked: {task.blockedReason}</p>
          )}
        </div>

        <Section title="Move to">
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4">
            {(TASK_TRANSITIONS[task.status] || []).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => move(s)}
                className="pressable flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium"
              >
                <StatusIcon status={s} size={15} />
                {STATUS_META[s].label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Details">
          <RowGroup>
            <Row
              icon={Flag}
              title="Priority"
              trailing={
                <span className="flex items-center gap-1.5 text-sm">
                  <span className="h-2 w-2 rounded-full" style={{ background: PRIORITY_META[task.priority]?.color }} />
                  {PRIORITY_META[task.priority]?.label}
                </span>
              }
              onClick={() => setPrioritySheet(true)}
            />
            {task.type !== 'subtask' && (
              <Row
                icon={Shapes}
                title="Type"
                trailing={<span className="text-sm font-medium" style={{ color: TASK_TYPE_META[task.type]?.color }}>{TASK_TYPE_META[task.type]?.label || 'Task'}</span>}
                onClick={() => setTypeSheet(true)}
              />
            )}
            <Row
              icon={Tag}
              title="Labels"
              trailing={<span className="max-w-[55vw] truncate text-sm text-text-2">{task.labels?.length ? labelsText(task.labels) : 'None'}</span>}
              onClick={() => setEditLabels(true)}
            />
            <Row
              icon={UserRound}
              title="Assignees"
              trailing={
                <span className="flex -space-x-2">
                  {assignees.length ? (
                    assignees.slice(0, 4).map((u) => (
                      <span key={u.id} className="rounded-full ring-2 ring-surface">
                        <Avatar name={u.name} src={u.avatarUrl} size="xs" />
                      </span>
                    ))
                  ) : (
                    <span className="text-sm text-text-2">Unassigned</span>
                  )}
                </span>
              }
              onClick={() => setPeople(true)}
            />
            <label className="relative flex min-h-[52px] w-full items-center gap-3 px-4 py-2.5 active:bg-surface-2">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-surface-3 text-text-2">
                <Icon as={CalendarDays} size="sm" />
              </span>
              <span className="flex-1 text-[15px]">Due date</span>
              <span className={cx('text-sm', due?.tone === 'overdue' ? 'text-danger' : 'text-text-2')}>{due ? due.text : 'None'}</span>
              <input
                type="date"
                aria-label="Due date"
                value={toDateInput(task.due)}
                onChange={(e) => update({ due: fromDateInput(e.target.value) }, 'Due date updated')}
                className="absolute inset-0 h-full w-full opacity-0"
              />
            </label>
            {task.issueKey && <Row icon={KeyRound} title="Key" value={task.issueKey} />}
            {task.project && <Row icon={FolderKanban} title="Project" value={task.project} />}
            {channel && <Row icon={Hash} title="Channel" value={`#${channel.name}`} />}
            <TaskSourceRow task={task} />
            {reporter && <Row icon={Pencil} title="Reporter" value={reporter.name} />}
            {task.updatedAt && <Row icon={Clock} title="Updated" value={shortAgo(task.updatedAt)} />}
          </RowGroup>
        </Section>

        <Section
          title="Description"
          action={
            <button type="button" className="text-[13px] font-medium text-accent-ink" onClick={() => setEditDesc(true)}>
              Edit
            </button>
          }
        >
          <div className="mx-4 rounded-card glass-tile p-4">
            {task.description ? <Markdown text={task.description} className="text-sm" /> : <p className="text-sm text-text-3">No description yet.</p>}
          </div>
          {aiOn && (
            <Button
              variant="secondary"
              size="sm"
              icon={Sparkles}
              className="mx-4 mt-3"
              onClick={() => askAiAbout(`Help me with this task: "${task.title}". ${task.description ? `Details: ${task.description}. ` : ''}Suggest subtasks and acceptance criteria.`)}
            >
              Break it down with AI
            </Button>
          )}
        </Section>
        <TaskDiscussionSection id={id} title={task.title} />
        <TaskExtras id={id} />
      </Body>

      <ActionSheet
        open={prioritySheet}
        onClose={() => setPrioritySheet(false)}
        title="Priority"
        actions={[...TASK_PRIORITIES].reverse().map((p) => ({
          label: `${PRIORITY_META[p].label}${p === task.priority ? '  ✓' : ''}`,
          onSelect: () => update({ priority: p }),
        }))}
      />
      <ActionSheet
        open={typeSheet}
        onClose={() => setTypeSheet(false)}
        title="Type"
        actions={TASK_TYPES.map((t) => ({
          label: `${TASK_TYPE_META[t].label}${t === task.type ? '  ✓' : ''}`,
          onSelect: () => update({ type: t }, `Now a ${TASK_TYPE_META[t].label.toLowerCase()}`),
        }))}
      />
      <PeoplePicker open={people} onClose={() => setPeople(false)} value={task.assigneeIds} onChange={(ids) => update({ assigneeIds: ids })} />
      <BlockersSheet
        open={Boolean(blocked)}
        blockers={blocked?.blockers || []}
        onClose={() => setBlocked(null)}
        onComplete={async () => {
          const { retry } = blocked;
          setBlocked(null);
          await retry();
        }}
      />
      <BlockedReasonDialog
        open={blockedAsk}
        onClose={() => setBlockedAsk(false)}
        onConfirm={(reason) => {
          setBlockedAsk(false);
          update({ status: 'blocked', blockedReason: reason }, 'Marked as blocked');
        }}
      />
      {editTitle && <EditTextSheet open title="Title" value={task.title} onClose={() => setEditTitle(false)} onSave={(t) => t.trim() && update({ title: t.trim() })} />}
      {editLabels && (
        <EditTextSheet open title="Labels (comma separated)" value={labelsText(task.labels)} onClose={() => setEditLabels(false)}
          onSave={(text) => update({ labels: parseLabels(text) }, 'Labels updated')} />
      )}
      {editDesc && <EditTextSheet open multiline title="Description" value={task.description} onClose={() => setEditDesc(false)} onSave={(d) => update({ description: d })} />}
      <Dialog
        open={trash}
        onClose={() => setTrash(false)}
        title="Move this task to trash?"
        body="You can restore it later from Trash in Tasks."
        confirmLabel="Move to trash"
        danger
        onConfirm={async () => {
          setTrash(false);
          try {
            await api().trashTask(id);
            invalidate('tasks');
            nav.pop();
            toast('Task moved to trash');
          } catch (err) {
            toast(err.message || 'Could not move the task', 'danger');
          }
        }}
      />
    </Screen>
  );
}

