import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  Plus, Search, CheckCircle2, Circle, Trash2, RotateCcw, Activity, LayoutGrid, List,
  ChevronLeft, Inbox, Send, Eye, Hash, GitBranch, Users, Bell, X, CheckSquare, Flag, LayoutTemplate, Clock, PenTool,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useIsMobile } from '../../hooks/useIsMobile';
import TaskModal from '../../components/tasksComp/TaskModal';
import WorkspaceTaskDetailPanel from '../../components/tasksComp/WorkspaceTaskDetailPanel';
import TransferRequestModal from '../../components/tasksComp/TransferRequestModal';
import TaskCompletionModal from '../../components/tasksComp/TaskCompletionModal';
import KanbanBoard from '../../components/tasksComp/KanbanBoard';
import SprintBoard from '../../components/tasksComp/SprintBoard';
import TimelineView from '../../components/tasksComp/TimelineView';
import WorkloadPanel from '../../components/tasksComp/WorkloadPanel';
import TimeReportView from '../../components/tasksComp/TimeReportView';
import MilestonesView from '../../components/tasksComp/MilestonesView';
import TaskTemplatesDialog from '../../components/tasksComp/TaskTemplatesDialog';
import { RepeatBadge } from '../../components/tasksComp/RepeatPicker';
import { useMilestones, templateToTaskDraft } from '../../components/tasksComp/useTaskPlanning';
import {
  StatusBadge, PriorityTag, IssueTypeIcon, ISSUE_TYPES, AvatarStack, fmtDate, isOverdue, tint, FONT,
} from '../../components/tasksComp/taskUi';
import { useTasks } from '../../contexts/TasksContext';
import { useAuth } from '../../contexts/AuthContext';
import { useContacts } from '../../contexts/ContactsContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { useToast } from '../../contexts/ToastContext';
import { PRIORITIES, PRIORITY_META, priorityLabel, statusLabel, canTransition, isClosed, STATUSES } from '../../utils/taskMeta';
import { taskAbilities, isCreator, isAssignee, deleteOnlyHides } from '../../utils/taskPermissions';
import WorkspacePanel, { PanelSection } from '../../components/layout/WorkspacePanel';
import { EmptyState } from '../../components/ui/page';
import '../../styles/gloss-x-panels.css';
import { usePlan } from '../../features/plan/usePlan';
import { useFlag } from '../../contexts/FeatureFlagsContext';
import { planBlock, blockedButtonProps, guardAction } from '../../features/plan/planLimit';
import '../../features/plan/plan.css';

/* ── Views: one filter per sidebar entry, used for both the list and its count ── */
// What an empty view means and what to do next.
const EMPTY = {
  'my-tasks': { title: 'Nothing on your list', text: 'Write down what you need to do. Only you see tasks you keep for yourself.' },
  'shared-tasks': { title: 'Nothing assigned to you', text: 'When a teammate gives you a task, it shows up here.' },
  'assigned-tasks': { title: 'You haven’t given out any tasks', text: 'Assign work to a teammate and follow its progress here.' },
  'all-tasks': { title: 'No tasks in this workspace yet', text: 'Tasks you and your team create appear here.' },
  'completed-tasks': { title: 'Nothing finished yet', text: 'Tasks marked done or cancelled move here.' },
};

const VIEWS = [
  // Labels match the phone app's chips (mobile/src/features/tasks/screens.jsx VIEWS).
  { key: 'my-tasks', label: 'My tasks', desc: 'Tasks you created for yourself.', Icon: Circle, scope: (t, me) => isCreator(t, me) && isAssignee(t, me) },
  { key: 'shared-tasks', label: 'Incoming', desc: 'Tasks assigned to you by others.', Icon: Inbox, scope: (t, me) => isAssignee(t, me) && !isCreator(t, me) },
  { key: 'assigned-tasks', label: 'Given', desc: 'Tasks you created for other people.', Icon: Send, scope: (t, me) => isCreator(t, me) && !isAssignee(t, me) },
  { key: 'all-tasks', label: 'All tasks', desc: 'Every workspace task you can see.', Icon: Eye, scope: () => true },
  null,
  { key: 'completed-tasks', label: 'Completed', desc: 'Done and cancelled tasks.', Icon: CheckCircle2, scope: () => true, closed: true },
  { key: 'deleted-tasks', label: 'Trash', desc: 'Restore tasks or delete them for good.', Icon: Trash2, trash: true },
];
const VIEW_BY_KEY = Object.fromEntries(VIEWS.filter(Boolean).map((v) => [v.key, v]));

/**
 * Tasks of one view. `withClosed` keeps done tasks (board/sprint need the Done
 * column); lists and sidebar counts use the same function without it. `anyStatus`
 * (while searching) keeps every status, so a search by key or title finds a ticket
 * even when it is done or cancelled.
 */
export function tasksForView(tasks, viewKey, me, { withClosed = false, anyStatus = false } = {}) {
  const view = VIEW_BY_KEY[viewKey] || VIEW_BY_KEY['all-tasks'];
  if (view.trash) return tasks.filter((t) => t.deleted);
  const inScope = tasks.filter((t) => !t.deleted && !t.isSubtask && view.scope(t, me));
  if (view.closed) return inScope.filter((t) => isClosed(t.status));
  if (anyStatus) return inScope;
  return withClosed ? inScope.filter((t) => t.status !== 'cancelled') : inScope.filter((t) => !isClosed(t.status));
}

const SORT_OPTIONS = [
  { id: 'priority', label: 'Priority' },
  { id: 'dueDate', label: 'Due date' },
  { id: 'status', label: 'Status' },
  { id: 'a-z', label: 'A–Z' },
  { id: 'newest', label: 'Newest' },
];
const PRIORITY_RANK = Object.fromEntries(PRIORITIES.map((p, i) => [p, PRIORITIES.length - i]));
const STATUS_RANK = Object.fromEntries(STATUSES.map((s, i) => [s, i]));

/** Layouts of the task list (the header strip). Milestones and Time report open from Planning. */
const VIEW_MODES = [
  { key: 'list', Icon: List, label: 'List' },
  { key: 'board', Icon: LayoutGrid, label: 'Board' },
  { key: 'sprint', Icon: Activity, label: 'Sprint' },
  { key: 'timeline', Icon: GitBranch, label: 'Timeline' },
  { key: 'workload', Icon: Users, label: 'Workload' },
];
const PLANNING_MODES = ['milestones', 'time'];

/** ?view= → the layout or planning view to show (unknown or missing → list). Exported for tests. */
export function viewModeFromSearch(search, { planning = true } = {}) {
  const v = new URLSearchParams(search || '').get('view');
  // Sprints and milestones belong to the planning flag; with it off they fall back to the list.
  if (!planning && (v === 'sprint' || v === 'milestones')) return 'list';
  return VIEW_MODES.some((m) => m.key === v) || PLANNING_MODES.includes(v) ? v : 'list';
}

const channelKey = (t) => t.channel?.id || 'none';
const TYPE_FILTERS = ['task', 'bug', 'epic'];

function ListRow({ task, view, selected, can, milestoneName, onOpen, onDelete, onRestore, onPurge, onTransferRequest, onTransferRespond }) {
  const done = task.status === 'done';
  const overdue = isOverdue(task);
  const pendingTransfer = task.transferRequest?.status === 'pending';
  return (
    <div className={`tasks-row tasks-row-body${selected ? ' is-selected' : ''}`} role="button" tabIndex={0}
      aria-label={task.title}
      onClick={() => onOpen(task)}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(task); }}>
      <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '2px', background: PRIORITY_META[task.priority]?.color }} />
      <span className="tk-col-type"><IssueTypeIcon type={task.issueType} /></span>

      <div style={{ minWidth: 0, padding: '8px 0' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
          {task.issueKey && <span style={{ fontSize: '10px', fontFamily: 'monospace', fontWeight: 700, color: 'var(--text-secondary)', flexShrink: 0 }}>{task.issueKey}</span>}
          <span style={{ fontSize: '13px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: done || task.deleted ? 'var(--text-secondary)' : 'var(--text-primary)', textDecoration: done ? 'line-through' : 'none' }}>
            {task.title}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '2px', fontSize: '11px', color: 'var(--text-secondary)', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap' }}>
          {task.channel?.name && <span className="tk-meta-channel">#{task.channel.name}</span>}
          {view === 'shared-tasks' && task.creator && <span>From <b style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{task.creator.username}</b></span>}
          {view === 'assigned-tasks' && task.assignees.length > 0 && <span>To <b style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{task.assignees.map((a) => a.username).join(', ')}</b></span>}
          <RepeatBadge task={task} compact />
          {milestoneName && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}><Flag size={10} style={{ color: 'var(--accent)' }} />{milestoneName}</span>}
          {task.subtasks?.length > 0 && <span>{task.subtasks.filter((s) => s.status === 'done').length}/{task.subtasks.length} subtasks</span>}
          {pendingTransfer && <span style={{ color: 'var(--accent)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '3px' }}><Send size={10} /> Transfer pending</span>}
          {task.status === 'blocked' && task.blockedReason && <span style={{ color: 'var(--state-danger)', overflow: 'hidden', textOverflow: 'ellipsis' }}>Blocked: {task.blockedReason}</span>}
          {task.labels?.slice(0, 3).map((l) => <span key={l} style={{ padding: '0 5px', borderRadius: 'var(--r-sm)', background: 'var(--accent-dim)', color: 'var(--text-primary)' }}>{l}</span>)}
        </div>
        {view === 'assigned-tasks' && pendingTransfer && can.handleTransfer && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', padding: '6px 8px', borderRadius: 'var(--r-sm)', background: 'var(--accent-dim)', border: `1px solid ${tint('var(--accent)', 30)}`, fontSize: '11px', color: 'var(--text-primary)' }}
            onClick={(e) => e.stopPropagation()}>
            <Bell size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              Transfer to <b>{task.transferRequest.requestedTo?.username || 'another member'}</b>{task.transferRequest.note ? ` — “${task.transferRequest.note}”` : ''}
            </span>
            <button type="button" className="tk-btn tk-btn-primary" style={{ padding: '2px 8px', fontSize: '11px' }} onClick={() => onTransferRespond(task.id, 'approve')}>Approve</button>
            <button type="button" className="tk-btn" style={{ padding: '2px 8px', fontSize: '11px' }} onClick={() => onTransferRespond(task.id, 'reject')}>Reject</button>
          </div>
        )}
      </div>

      <span className="tk-col-channel" style={{ fontSize: '12px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {task.channel?.name ? `#${task.channel.name}` : '—'}
      </span>
      <span className="tk-col-priority"><PriorityTag priority={task.priority} /></span>
      <span className="tk-col-due" style={{ fontSize: '12px', whiteSpace: 'nowrap', color: overdue ? 'var(--state-danger)' : 'var(--text-secondary)', fontWeight: overdue ? 700 : 400 }}>
        {task.dueDate ? fmtDate(task.dueDate) : '—'}
      </span>
      <span className="tk-col-status" style={{ minWidth: 0 }}><StatusBadge status={task.status} /></span>
      <span className="tk-col-assignee"><AvatarStack users={task.assignees} size={20} max={3} /></span>

      <span className="tk-col-actions tk-row-actions" onClick={(e) => e.stopPropagation()}>
        {task.deleted ? (
          <>
            {can.restore && <button type="button" className="tk-icon-btn" title="Restore" aria-label="Restore" onClick={() => onRestore(task.id)}><RotateCcw size={13} /></button>}
            {can.purge && <button type="button" className="tk-icon-btn danger" title="Delete forever" aria-label="Delete forever" onClick={() => onPurge(task)}><Trash2 size={13} /></button>}
          </>
        ) : (
          <>
            {can.transfer && <button type="button" className="tk-icon-btn" title="Request transfer" aria-label="Request transfer" onClick={() => onTransferRequest(task)}><Send size={13} /></button>}
            {can.del && <button type="button" className="tk-icon-btn danger" title={can.edit ? 'Move to trash' : 'Remove from my list'} aria-label="Delete" onClick={() => onDelete(task)}><Trash2 size={13} /></button>}
          </>
        )}
      </span>
    </div>
  );
}

/**
 * Tasks: views on the left (Views · Planning · By channel), the list on the right.
 * `section="reviews"` (the /reviews routes) shows `children` — design reviews — in the main
 * area with Planning → Design reviews selected.
 */
export default function MyTasks({ section, children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const planningOn = useFlag('planning');
  const reviewsOn = useFlag('designReviews');
  const reviewsMode = section === 'reviews' && reviewsOn;
  const viewModes = planningOn ? VIEW_MODES : VIEW_MODES.filter((m) => m.key !== 'sprint');
  const requestedView = new URLSearchParams(location.search).get('tab');
  // All tasks unless another view is asked for (like the phone app).
  const activeView = VIEW_BY_KEY[requestedView] ? requestedView : 'all-tasks';
  // The layout lives in the URL (?view=) so back and refresh keep it.
  const viewMode = reviewsMode ? null : viewModeFromSearch(location.search, { planning: planningOn });

  const {
    tasks, loading, refreshing, workspaceId, createTask, updateTask, patchTaskLocal, deleteTask, restoreTask,
    permanentlyDeleteTask, handleTransferResponse, requestTransfer, fetchTask,
    hasMoreTasks, totalTasks, loadingMore, loadMoreTasks, searchAllTasks,
  } = useTasks();
  const { user } = useAuth();
  const { members, channels } = useContacts();
  const { activeWorkspace } = useWorkspace();
  const { showToast } = useToast();
  const isMobile = useIsMobile();

  const currentUserId = user?._id || user?.id;
  const permCtx = useMemo(() => ({ userId: currentUserId, role: activeWorkspace?.role }), [currentUserId, activeWorkspace?.role]);
  const abilitiesOf = useCallback((t) => taskAbilities(t, permCtx), [permCtx]);

  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState('priority');
  const [channelFilter, setChannelFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [showModal, setShowModal] = useState(false);
  const [mobileShowList, setMobileShowList] = useState(reviewsMode);
  const [selectedId, setSelectedId] = useState(null);
  // An open task fills the main window by default (the list steps aside); remembered per browser.
  const [taskWide, setTaskWide] = useState(() => {
    try { return localStorage.getItem('oru.tasks.wide') !== 'false'; } catch { return true; }
  });
  const toggleTaskWide = () => setTaskWide((w) => {
    try { localStorage.setItem('oru.tasks.wide', String(!w)); } catch { /* private mode */ }
    return !w;
  });
  const [confirm, setConfirm] = useState(null); // { mode, task, to? }
  const [transferTask, setTransferTask] = useState(null);
  const [prefill, setPrefill] = useState(null); // template draft for the create dialog
  const [templatesOpen, setTemplatesOpen] = useState(null); // null | 'manage' | 'use'
  const planning = useMilestones(planningOn ? workspaceId : null, (m) => showToast(m, 'error'));
  const milestoneNames = useMemo(() => new Map(planning.milestones.map((m) => [m.id, m.name])), [planning.milestones]);

  useEffect(() => { setChannelFilter('all'); }, [activeView]);

  // /workspace/:ws/tasks/:taskId (notification links) opens that task's detail panel.
  const { taskId: routeTaskId } = useParams();
  useEffect(() => {
    if (!routeTaskId) return undefined;
    let cancelled = false;
    fetchTask(routeTaskId).then((t) => {
      if (cancelled) return;
      if (t?.id) setSelectedId(t.id);
      else showToast('That task is no longer available', 'error');
    });
    return () => { cancelled = true; };
  }, [routeTaskId, fetchTask, showToast]);

  const selectedTask = selectedId ? tasks.find((t) => t.id === selectedId) || null : null;

  const counts = useMemo(() => Object.fromEntries(
    VIEWS.filter(Boolean).map((v) => [v.key, tasksForView(tasks, v.key, currentUserId).length]),
  ), [tasks, currentUserId]);

  const applyFilters = useCallback((list, { skipChannel = false } = {}) => {
    let out = list;
    const q = search.trim().toLowerCase();
    if (q) out = out.filter((t) => t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || (t.issueKey || '').toLowerCase().includes(q)
      || (t.labels || []).some((l) => l.toLowerCase().includes(q)));
    if (!skipChannel && channelFilter !== 'all') out = out.filter((t) => channelKey(t) === channelFilter);
    if (priorityFilter !== 'all') out = out.filter((t) => t.priority === priorityFilter);
    if (typeFilter !== 'all') out = out.filter((t) => (t.issueType || 'task') === typeFilter);
    return [...out].sort((a, b) => {
      if (sortOrder === 'priority') return (PRIORITY_RANK[b.priority] || 0) - (PRIORITY_RANK[a.priority] || 0);
      if (sortOrder === 'dueDate') return new Date(a.dueDate || '2999-01-01') - new Date(b.dueDate || '2999-01-01');
      if (sortOrder === 'status') return (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99);
      if (sortOrder === 'a-z') return a.title.localeCompare(b.title);
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }, [search, channelFilter, priorityFilter, typeFilter, sortOrder]);

  const boardMode = viewMode === 'board' || viewMode === 'sprint';
  const searching = search.trim().length > 0;
  const viewTasks = useMemo(
    () => tasksForView(tasks, activeView, currentUserId, { withClosed: boardMode, anyStatus: searching }),
    [tasks, activeView, currentUserId, boardMode, searching],
  );
  const shown = useMemo(() => applyFilters(viewTasks), [applyFilters, viewTasks]);

  // Channel sidebar counts follow the other filters (search/priority) but not the channel itself.
  const channelGroups = useMemo(() => {
    const groups = new Map();
    for (const t of applyFilters(viewTasks, { skipChannel: true })) {
      const key = channelKey(t);
      const g = groups.get(key) || { key, name: t.channel?.name || 'No channel', count: 0 };
      g.count += 1;
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.count - a.count);
  }, [applyFilters, viewTasks]);
  const channelTotal = channelGroups.reduce((n, g) => n + g.count, 0);

  /* ── Actions ── */
  const openTask = useCallback((t) => setSelectedId(t.id), []);

  const changeStatus = useCallback((task, to) => {
    if (!task || task.status === to) return;
    if (!abilitiesOf(task).status) {
      showToast('Only the creator, assignees or workspace admins can change this task’s status', 'error');
      return;
    }
    if (!canTransition(task.status, to)) {
      showToast(`A ${statusLabel(task.status).toLowerCase()} task can’t move to ${statusLabel(to)}`, 'error');
      return;
    }
    if (to === 'blocked') setConfirm({ mode: 'blocked', task, to });
    else if (to === 'done') setConfirm({ mode: 'completion', task, to });
    else updateTask(task.id, { status: to });
  }, [abilitiesOf, showToast, updateTask]);

  const askDelete = useCallback((task) => {
    setConfirm({ mode: deleteOnlyHides(task, permCtx) ? 'hide' : 'deletion', task });
  }, [permCtx]);

  const runConfirm = async (text) => {
    const { mode, task } = confirm;
    if (mode === 'blocked') {
      if (await updateTask(task.id, { status: 'blocked', blockedReason: text })) setConfirm(null);
      return;
    }
    if (mode === 'completion') {
      const ok = await updateTask(task.id, text ? { status: 'done', completionNote: text } : { status: 'done' });
      if (ok) setConfirm(null);
      return;
    }
    if (mode === 'deletion' || mode === 'hide') {
      const ok = await deleteTask(task.id, { hideOnly: mode === 'hide' });
      if (ok) { setConfirm(null); if (mode === 'hide' && selectedId === task.id) setSelectedId(null); }
      return;
    }
    if (mode === 'purge') {
      const ok = await permanentlyDeleteTask(task.id);
      if (ok) { setConfirm(null); if (selectedId === task.id) setSelectedId(null); }
    }
  };

  // Views and layouts are query params of /tasks; from the reviews pages they lead back to it.
  const goTasks = (changes) => {
    const params = new URLSearchParams(reviewsMode ? '' : location.search);
    Object.entries(changes).forEach(([k, v]) => (v ? params.set(k, v) : params.delete(k)));
    const qs = params.toString();
    if (reviewsMode) navigate(`/workspace/${workspaceId}/tasks${qs ? `?${qs}` : ''}`);
    else navigate(`${location.pathname}${qs ? `?${qs}` : ''}`, { replace: true });
    if (isMobile) setMobileShowList(true);
  };
  const setView = (key) => goTasks({ tab: key });
  const setViewMode = (mode) => goTasks({ view: mode === 'list' ? null : mode });
  const openReviews = () => {
    navigate(`/workspace/${workspaceId}/reviews`);
    if (isMobile) setMobileShowList(true);
  };

  const view = VIEW_BY_KEY[activeView];
  const canCreate = !view.trash && !view.closed;
  // Free plan: active tasks per workspace, and per creator (for yourself / for others).
  const { plan } = usePlan(workspaceId || false);
  const wsTaskBlock = planBlock(plan, 'tasks.perWorkspace');
  const selfTaskBlock = planBlock(plan, 'tasks.selfCreated');
  const othersTaskBlock = planBlock(plan, 'tasks.assignedToOthers');
  const taskBlock = wsTaskBlock.blocked ? wsTaskBlock : (selfTaskBlock.blocked && othersTaskBlock.blocked ? selfTaskBlock : wsTaskBlock);
  const partialTaskHint = !taskBlock.blocked ? (selfTaskBlock.reason || othersTaskBlock.reason) : '';
  const openNewTask = guardAction(taskBlock, () => setShowModal(true));
  const openTaskTemplates = guardAction(taskBlock, () => setTemplatesOpen('use'));

  /* ── First load only: skeleton. Later refreshes happen silently. ── */
  // Only some pages are loaded: a search or type filter also asks the server, so it
  // finds tasks that are not loaded yet (they join the list).
  const [searchingAll, setSearchingAll] = useState(false);
  useEffect(() => {
    if (!hasMoreTasks || (!search.trim() && typeFilter === 'all')) return undefined;
    let live = true;
    const timer = setTimeout(async () => {
      setSearchingAll(true);
      await searchAllTasks({ q: search, type: typeFilter });
      if (live) setSearchingAll(false);
    }, 300);
    return () => { live = false; clearTimeout(timer); setSearchingAll(false); };
  }, [search, typeFilter, hasMoreTasks, searchAllTasks]);

  if (loading && !reviewsMode) {
    return (
      <div className="tasks-ui" style={{ display: 'flex', height: '100%', overflow: 'hidden', background: 'var(--bg-base)' }}>
        {!isMobile && (
          <div className="gl-x-tasks-side">
            <WorkspacePanel icon={CheckSquare} title="Tasks" subtitle={activeWorkspace?.name}>
              <div className="tk-shimmer" style={{ padding: '6px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {[100, 80, 90, 70, 85].map((w, i) => <div key={i} style={{ height: '26px', background: 'var(--bg-hover)', width: `${w}%` }} />)}
              </div>
            </WorkspacePanel>
          </div>
        )}
        <div className="tk-shimmer" style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '20px', gap: '12px' }}>
          <div style={{ height: '20px', width: '180px', background: 'var(--bg-active)' }} />
          {[90, 75, 85, 65, 80].map((w, i) => <div key={i} style={{ height: '44px', background: 'var(--bg-hover)', width: `${w}%` }} />)}
        </div>
      </div>
    );
  }

  // A task you just created must be visible: drop filters that would hide it.
  const createAndReveal = async (data) => {
    const created = await createTask(data);
    if (created?.length && applyFilters(created).length === 0) {
      setSearch(''); setChannelFilter('all'); setPriorityFilter('all'); setTypeFilter('all');
    }
    return created;
  };

  const filtered = Boolean(search || channelFilter !== 'all' || priorityFilter !== 'all' || typeFilter !== 'all');


  return (
    <div className="tasks-ui" style={{ display: 'flex', height: '100%', overflow: 'hidden', background: 'var(--bg-base)', fontFamily: FONT }}>

      {/* ── Views sidebar ── */}
      <nav aria-label="Task views" className={`gl-x-tasks-side${isMobile ? ' is-mobile' : ''}`}
        style={{ display: (isMobile && mobileShowList) ? 'none' : 'block' }}>
        <WorkspacePanel
          icon={CheckSquare}
          title="Tasks"
          subtitle={activeWorkspace?.name}
          actions={canCreate && (
            <button type="button" className="gl-icon-btn" onClick={openNewTask} title="New task" aria-label="New task" {...blockedButtonProps(taskBlock)}>
              <Plus size={15} />
            </button>
          )}
        >
          <PanelSection label="Views">
            {VIEWS.map((v, i) => (v === null
              ? <div key={`sep-${i}`} style={{ height: '1px', background: 'var(--border-subtle)', margin: '6px 14px' }} />
              : (
                <button key={v.key} type="button" onClick={() => setView(v.key)} aria-current={!reviewsMode && activeView === v.key ? 'page' : undefined}
                  className={`gl-item${!reviewsMode && activeView === v.key ? ' is-active' : ''}`}>
                  <v.Icon size={14} className="gl-x-item-icon" />
                  <span className="gl-x-item-title">{v.label}</span>
                  <span className="gl-count" style={{ fontVariantNumeric: 'tabular-nums' }}>{counts[v.key] || 0}</span>
                </button>
              )))}
          </PanelSection>

          <PanelSection label="Planning">
            {planningOn && (
            <button type="button" className={`gl-item${viewMode === 'milestones' ? ' is-active' : ''}`} aria-current={viewMode === 'milestones' ? 'page' : undefined} onClick={() => setViewMode('milestones')}>
              <Flag size={14} className="gl-x-item-icon" />
              <span className="gl-x-item-title">Milestones</span>
              <span className="gl-count">{planning.milestones.length}</span>
            </button>
            )}
            <button type="button" className={`gl-item${viewMode === 'time' ? ' is-active' : ''}`} aria-current={viewMode === 'time' ? 'page' : undefined} onClick={() => setViewMode('time')}>
              <Clock size={14} className="gl-x-item-icon" />
              <span className="gl-x-item-title">Time report</span>
            </button>
            {reviewsOn && (
            <button type="button" className={`gl-item${reviewsMode ? ' is-active' : ''}`} aria-current={reviewsMode ? 'page' : undefined} onClick={openReviews}>
              <PenTool size={14} className="gl-x-item-icon" />
              <span className="gl-x-item-title">Design reviews</span>
            </button>
            )}
            <button type="button" className="gl-item" onClick={() => setTemplatesOpen('manage')}>
              <LayoutTemplate size={14} className="gl-x-item-icon" />
              <span className="gl-x-item-title">Templates</span>
            </button>
          </PanelSection>

          {channelGroups.length > 0 && !isMobile && !reviewsMode && (
            <PanelSection label="By channel">
              {[{ key: 'all', name: 'All channels', count: channelTotal }, ...channelGroups].map((g) => (
                <button key={g.key} type="button" onClick={() => setChannelFilter(g.key)} aria-pressed={channelFilter === g.key}
                  className="gl-item" style={{ minHeight: '28px' }}>
                  <Hash size={12} className="gl-x-item-icon" />
                  <span className="gl-x-item-title" style={{ fontSize: '12px' }}>{g.name}</span>
                  <span className="gl-count">{g.count}</span>
                </button>
              ))}
            </PanelSection>
          )}
        </WorkspacePanel>
      </nav>

      {/* ── Main: design reviews (Planning → Design reviews) ── */}
      {reviewsMode && (
        <main aria-label="Design reviews"
          style={{ flex: 1, minWidth: 0, display: (isMobile && !mobileShowList) ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {children}
        </main>
      )}

      {/* ── Main ── */}
      {!reviewsMode && (
      <div style={{ flex: 1, minWidth: 0, display: (isMobile && !mobileShowList) ? 'none' : 'flex', overflow: 'hidden' }}>
        <div className="tasks-main" style={{ flex: 1, minWidth: 0, display: selectedTask && taskWide && !isMobile ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden' }}>

          <header className="gl-x-tasks-head">
            {refreshing && (
              <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: -1, height: '2px', overflow: 'hidden' }}>
                <div style={{ width: '40%', height: '100%', background: 'var(--accent)', animation: 'tk-progress 1s linear infinite' }} />
              </div>
            )}
            <div className="gl-x-tasks-top">
              {isMobile && (
                <button type="button" className="gl-icon-btn" onClick={() => setMobileShowList(false)} aria-label="Back to views"><ChevronLeft size={18} /></button>
              )}
              <div className="gl-x-tasks-title">
                <h1>{view.label}</h1>
                {!isMobile && <p>{view.desc}</p>}
                {canCreate && (taskBlock.blocked || partialTaskHint) && (
                  <p className="pl-hint" data-testid="task-plan-hint">{taskBlock.blocked ? taskBlock.reason : partialTaskHint}</p>
                )}
              </div>
              {canCreate && (
                <button type="button" className="gl-btn gl-btn--ghost" onClick={openTaskTemplates} title="New task from a template" {...blockedButtonProps(taskBlock)}>
                  <LayoutTemplate size={13} /> {!isMobile && 'From template'}
                </button>
              )}
              {canCreate && (
                <button type="button" className="gl-btn gl-btn--primary" onClick={openNewTask} {...blockedButtonProps(taskBlock)}>
                  <Plus size={13} strokeWidth={2.5} /> Create
                </button>
              )}
            </div>
            <div className="gl-x-tasks-toolbar" role="toolbar" aria-label="Filter and view">
              <div className="gl-search">
                <Search size={13} />
                <input className="gl-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, key or label…" aria-label="Search tasks" style={{ paddingRight: search ? '28px' : undefined }} />
                {search && <button type="button" className="gl-icon-btn gl-x-xs" onClick={() => setSearch('')} aria-label="Clear search" style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)' }}><X size={12} /></button>}
              </div>
              <select className="gl-input" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} aria-label="Sort by">
                {SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>Sort: {o.label}</option>)}
              </select>
              <select className="gl-input" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} aria-label="Priority filter">
                <option value="all">All priorities</option>
                {PRIORITIES.map((p) => <option key={p} value={p}>{priorityLabel(p)}</option>)}
              </select>
              <select className="gl-input" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Type filter">
                <option value="all">All types</option>
                {TYPE_FILTERS.map((t) => <option key={t} value={t}>{ISSUE_TYPES[t].label}s</option>)}
              </select>
              <div className="gl-tabs gl-x-tabs-fit gl-x-vs" role="group" aria-label="Layout">
                {viewModes.map(({ key, Icon, label }) => (
                  <button key={key} type="button" className={`gl-tab${viewMode === key ? ' is-active' : ''}`} onClick={() => setViewMode(key)} aria-pressed={viewMode === key} title={label}>
                    <Icon size={14} /><span className="tk-vs-label">{label}</span>
                  </button>
                ))}
              </div>
              <span className="gl-x-tasks-count">
                {viewMode !== 'workload' && viewMode !== 'milestones' && viewMode !== 'time' && `${shown.length} ${shown.length === 1 ? 'task' : 'tasks'}`}
              </span>
            </div>
          </header>

          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            {viewMode === 'workload' ? (
              <WorkloadPanel workspaceId={workspaceId} />
            ) : viewMode === 'time' ? (
              <TimeReportView workspaceId={workspaceId} onOpenTask={(id) => setSelectedId(id)} />
            ) : viewMode === 'milestones' ? (
              <MilestonesView
                planning={planning}
                tasks={tasks}
                onOpenTask={openTask}
                canLink={(t) => abilitiesOf(t).edit}
                onLink={(taskId, milestoneId) => updateTask(taskId, { milestoneId }, { successMessage: milestoneId ? 'Added to milestone' : 'Removed from milestone' })}
              />
            ) : shown.length === 0 ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <EmptyState
                  icon={view.trash ? Trash2 : filtered ? Search : view.Icon}
                  title={view.trash ? 'Trash is empty' : filtered ? 'No matching tasks' : EMPTY[view.key]?.title || 'No tasks here'}
                  text={view.trash ? 'Tasks you delete appear here so you can restore them.' : filtered ? 'Try a different search or clear the filters.' : EMPTY[view.key]?.text}
                  action={filtered ? (
                    <button type="button" className="gl-btn gl-btn--ghost" onClick={() => { setSearch(''); setChannelFilter('all'); setPriorityFilter('all'); setTypeFilter('all'); }}>Clear filters</button>
                  ) : canCreate && (
                    <button type="button" className="gl-btn gl-btn--primary" onClick={openNewTask} {...blockedButtonProps(taskBlock)}>
                      <Plus size={13} strokeWidth={2.5} /> {view.key === 'assigned-tasks' ? 'Assign a task' : 'Create task'}
                    </button>
                  )}
                />
              </div>
            ) : viewMode === 'board' ? (
              <KanbanBoard tasks={shown} onTaskClick={openTask} onStatusChange={changeStatus} canMove={(t) => !t.deleted && abilitiesOf(t).status} />
            ) : viewMode === 'sprint' ? (
              <SprintBoard tasks={shown} workspaceId={workspaceId} onTaskClick={openTask}
                canLink={(t) => !t.deleted && abilitiesOf(t).edit}
                onLink={(taskId, sprintId) => updateTask(taskId, { sprintId }, { successMessage: sprintId ? 'Added to sprint' : 'Removed from sprint' })} />
            ) : viewMode === 'timeline' ? (
              <TimelineView tasks={shown} onTaskClick={openTask} />
            ) : (
              <div className="tasks-list" style={{ height: '100%', overflowY: 'auto', scrollbarWidth: 'thin' }}>
                <div className="tasks-row tasks-row-head" role="row">
                  <span className="tk-col-type" />
                  <span>Summary</span>
                  <span className="tk-col-channel">Channel</span>
                  <span className="tk-col-priority">Priority</span>
                  <span className="tk-col-due">Due date</span>
                  <span className="tk-col-status">Status</span>
                  <span className="tk-col-assignee">Assignee</span>
                  <span className="tk-col-actions" />
                </div>
                {shown.map((task) => (
                  <ListRow
                    key={task.id}
                    task={task}
                    view={activeView}
                    selected={task.id === selectedId}
                    can={abilitiesOf(task)}
                    milestoneName={task.milestoneId ? milestoneNames.get(task.milestoneId) : null}
                    onOpen={openTask}
                    onDelete={askDelete}
                    onRestore={restoreTask}
                    onPurge={(t) => setConfirm({ mode: 'purge', task: t })}
                    onTransferRequest={setTransferTask}
                    onTransferRespond={handleTransferResponse}
                  />
                ))}
              </div>
            )}
          </div>
          {hasMoreTasks && !['workload', 'time'].includes(viewMode) && (
            <div className="tasks-more" role="status" aria-live="polite"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', flexWrap: 'wrap', padding: '8px 12px', borderTop: '1px solid var(--border-subtle)', fontSize: '12px', color: 'var(--text-muted)' }}>
              <span>
                {searchingAll ? 'Searching all tasks…' : `${tasks.length}${totalTasks != null ? ` of ${totalTasks}` : ''} tasks loaded`}
              </span>
              <button type="button" className="gl-btn gl-btn--ghost" onClick={loadMoreTasks} disabled={loadingMore} style={{ minHeight: '32px' }}>
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>

        {selectedTask && (
          <WorkspaceTaskDetailPanel
            fullScreen={isMobile}
            wide={taskWide && !isMobile}
            onToggleWide={toggleTaskWide}
            task={selectedTask}
            members={members || []}
            allTasks={tasks}
            milestones={planning.milestones}
            can={abilitiesOf(selectedTask)}
            onClose={() => {
              setSelectedId(null);
              if (routeTaskId) navigate(`/workspace/${workspaceId}/tasks${location.search}`, { replace: true });
            }}
            onUpdate={updateTask}
            onStatusChange={changeStatus}
            onDelete={askDelete}
            onRestore={restoreTask}
            onRequestTransfer={setTransferTask}
            onTransferRespond={handleTransferResponse}
            onPatchLocal={patchTaskLocal}
            onFetch={fetchTask}
          />
        )}
      </div>
      )}

      {showModal && (
        <TaskModal
          channels={channels || []}
          teamMembers={members || []}
          milestones={planning.milestones}
          prefill={prefill}
          onClose={() => { setShowModal(false); setPrefill(null); }}
          onAddTask={createAndReveal}
        />
      )}

      <TaskTemplatesDialog
        open={!!templatesOpen}
        workspaceId={workspaceId}
        onClose={() => setTemplatesOpen(null)}
        onUse={templatesOpen === 'use' ? (t) => { setPrefill(templateToTaskDraft(t)); setTemplatesOpen(null); setShowModal(true); } : undefined}
      />

      {confirm && (
        <TaskCompletionModal key={`${confirm.mode}-${confirm.task.id}`} task={confirm.task} mode={confirm.mode} onClose={() => setConfirm(null)} onConfirm={runConfirm} />
      )}

      {transferTask && (
        <TransferRequestModal
          task={transferTask}
          members={members || []}
          currentUserId={currentUserId}
          onClose={() => setTransferTask(null)}
          onConfirm={async (newAssigneeId, note) => {
            const m = (members || []).find((x) => String(x._id || x.id) === String(newAssigneeId));
            const ok = await requestTransfer(transferTask.id, newAssigneeId, note, m ? { _id: newAssigneeId, username: m.username } : undefined);
            if (ok) setTransferTask(null);
          }}
        />
      )}
    </div>
  );
}
