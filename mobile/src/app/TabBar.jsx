// The phone tab bar: five places (Home · Chats · Tasks · Notes · Activity unless the person
// changed them). The line above it is a handle: drag it up (or tap it) for the drawer with
// everything else — Files, Knowledge, Huddles, Automations, Integrations, Agents, Saved,
// Settings — and Edit, which picks the five places on the bar (app/tabBarPrefs.js).
import { useEffect, useRef, useState } from 'react';
import { useBump } from '../lib/motion.js';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Bookmark, Bot, CalendarDays, Check, ChevronDown, ChevronUp, Ellipsis, Pencil, Plug, Settings, Workflow } from 'lucide-react';
import { prefs } from '../native/storage.js';
import { nav, useNav } from './nav.js';
import { useFlag } from '../config/flags.js';
import { useUnreadCounts, useTasks } from '../data/hooks.js';
import { useSession } from '../data/session.js';
import { cx } from '../ui/cx.js';
import { Icon } from '../ui/Icon.jsx';
import { Sheet, useOverlay } from '../ui/Overlay.jsx';
import { Button } from '../ui/Button.jsx';
import { dueLabel } from '../lib/time.js';
import { useKeyboard } from '../native/keyboard.js';
import { tap } from '../native/index.js';
import { useLayout } from './layout.js';
import { BAR_CHOICES, MAX_BAR, MIN_BAR, TAB_META, setBarItems, useTabBar } from './tabBarPrefs.js';

export function useDueSoonCount() {
  const { data } = useTasks();
  const me = useSession((s) => s.user?.id);
  return (data || []).filter(
    (t) => t.assigneeIds.includes(me) && !['done', 'cancelled'].includes(t.status) && ['overdue', 'today'].includes(dueLabel(t.due)?.tone),
  ).length;
}

/** Drawer places that aren't tabs: opened as screens in the current tab. */
const MORE = [
  { id: 'calendar', label: 'Calendar', icon: CalendarDays, open: () => nav.push('calendar') },
  { id: 'automations', label: 'Automations', icon: Workflow, open: () => nav.push('automations') },
  { id: 'integrations', label: 'Integrations', icon: Plug, open: () => nav.push('integrations') },
  { id: 'agents', label: 'Agents', icon: Bot, open: () => nav.push('agents') },
  { id: 'saved', label: 'Saved', icon: Bookmark, open: () => nav.push('saved') },
  { id: 'settings', label: 'Settings', icon: Settings, open: () => nav.push('settings') },
];

/** One drawer row: icon tile, label and padding. */
const ROW_H = 100;

function EditBarSheet({ open, onClose }) {
  const items = useTabBar((s) => s.items);
  const notesOn = useFlag('notes');
  const [draft, setDraft] = useState(items);
  useEffect(() => {
    if (open) setDraft(items);
  }, [open, items]);
  const choices = BAR_CHOICES.filter((t) => t !== 'notes' || notesOn);
  const toggle = (t) => {
    if (t === 'home') return;
    setDraft((d) => (d.includes(t) ? (d.length > MIN_BAR ? d.filter((x) => x !== t) : d) : d.length < MAX_BAR ? [...d, t] : d));
  };
  const move = (t, by) =>
    setDraft((d) => {
      const i = d.indexOf(t);
      const j = i + by;
      if (i < 0 || j < 0 || j >= d.length) return d;
      const next = [...d];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit tab bar"
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setDraft(['home', 'chats', 'tasks', 'notes', 'activity'])}>
            Reset
          </Button>
          <Button
            className="flex-1"
            onClick={() => {
              setBarItems(draft);
              onClose();
            }}
          >
            Save
          </Button>
        </div>
      }
    >
      <p className="px-5 pb-2 text-[13px] text-text-2">
        Pick {MIN_BAR} to {MAX_BAR} places for the bar and put them in order. Home always stays. Everything else is in the drawer above the bar.
      </p>
      <ul className="px-3 pb-3">
        {draft.map((t, i) => (
          <li key={t} className="flex items-center gap-3 rounded-xl px-2 py-2">
            <button type="button" onClick={() => toggle(t)} disabled={t === 'home'} aria-label={`Remove ${TAB_META[t].label}`} className="grid h-6 w-6 place-items-center rounded-md bg-gold text-on-accent disabled:opacity-60">
              <Icon as={Check} size={14} />
            </button>
            <Icon as={TAB_META[t].icon} size={20} className="text-text-2" />
            <span className="flex-1 text-[15px]">{TAB_META[t].label}</span>
            <button type="button" aria-label={`Move ${TAB_META[t].label} up`} disabled={i === 0} onClick={() => move(t, -1)} className="grid h-8 w-8 place-items-center rounded-lg text-text-2 disabled:opacity-30">
              <Icon as={ArrowUp} size={16} />
            </button>
            <button type="button" aria-label={`Move ${TAB_META[t].label} down`} disabled={i === draft.length - 1} onClick={() => move(t, 1)} className="grid h-8 w-8 place-items-center rounded-lg text-text-2 disabled:opacity-30">
              <Icon as={ArrowDown} size={16} />
            </button>
          </li>
        ))}
        {choices
          .filter((t) => !draft.includes(t))
          .map((t) => (
            <li key={t} className="flex items-center gap-3 rounded-xl px-2 py-2">
              <button
                type="button"
                onClick={() => toggle(t)}
                disabled={draft.length >= MAX_BAR}
                aria-label={`Add ${TAB_META[t].label}`}
                className="h-6 w-6 rounded-md border border-line-strong disabled:opacity-40"
              />
              <Icon as={TAB_META[t].icon} size={20} className="text-text-3" />
              <span className="flex-1 text-[15px] text-text-2">{TAB_META[t].label}</span>
            </li>
          ))}
      </ul>
    </Sheet>
  );
}

export function TabBar({ pane = null } = {}) {
  const tab = useNav((s) => s.tab);
  const setTab = useNav((s) => s.setTab);
  const notesOn = useFlag('notes');
  const unread = useUnreadCounts();
  const due = useDueSoonCount();
  const keyboardOpen = useKeyboard((s) => s.open);
  const bar = useTabBar((s) => s.items);
  const open = useNav((s) => s.drawerOpen);
  // The arrow stops nudging once the drawer has been opened on this device.
  const [seenDrawer, setSeenDrawer] = useState(() => Boolean(prefs.get('tabbar.drawerSeen')));
  useEffect(() => {
    if (open && !seenDrawer) {
      prefs.set('tabbar.drawerSeen', true);
      setSeenDrawer(true);
    }
  }, [open, seenDrawer]);
  const setOpen = (v) => useNav.getState().setDrawerOpen(typeof v === 'function' ? v(useNav.getState().drawerOpen) : v);
  const [pull, setPull] = useState(0); // drawer height while dragging
  const [editing, setEditing] = useState(false);
  const drag = useRef(null);
  useOverlay(open, () => setOpen(false));

  const badges = { chats: unread.channels + unread.dms, tasks: due, activity: unread.notifications };
  const items = bar.filter((t) => t !== 'notes' || notesOn).map((id) => ({ id, ...TAB_META[id], badge: badges[id] || 0 }));
  const drawerTabs = BAR_CHOICES.filter((t) => !bar.includes(t) && (t !== 'notes' || notesOn));

  // Tablets: the same floating dock, centred under both panes, with a More button in place of
  // the drag handle (its drawer holds every other place).
  const splitLayout = useLayout((st) => st.split);
  // The centred dock with More is the split layout's (tablets in landscape); a tablet held
  // upright uses the phone layout and the phone's dock.
  const tablet = splitLayout;
  // Five across, like the five tabs on the dock (the ten places fill two rows).
  const cols = 5;
  const DRAWER_H = Math.ceil((drawerTabs.length + MORE.length + 1) / cols) * ROW_H + 24;

  if (keyboardOpen) return null;

  const height = drag.current ? pull : open ? DRAWER_H : 0;
  const onHandleDown = (e) => {
    drag.current = { y: e.clientY, base: open ? DRAWER_H : 0, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setPull(open ? DRAWER_H : 0);
  };
  const onHandleMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.y - e.clientY;
    if (Math.abs(dy) > 4) d.moved = true;
    setPull(Math.max(0, Math.min(DRAWER_H + 24, d.base + dy)));
  };
  const onHandleUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const next = d.moved ? pull > DRAWER_H / 3 : !open;
    if (next !== open) tap('select');
    setOpen(next);
  };
  // Opening a place from the drawer: Back from it brings the drawer back (nav.js drawerReturn).
  const go = (fn, { remember = true } = {}) => {
    const from = useNav.getState().tab;
    setOpen(false);
    fn();
    if (remember) useNav.getState().openedFromDrawer(from);
  };

  // The glass pill sits under the active tab (or under More while the drawer is open).
  const slots = items.length + (tablet ? 1 : 0);
  const tabIndex = items.findIndex((it) => it.id === tab);
  const activeIndex = tablet && open ? items.length : tabIndex;

  return (
    <>
      {(open || height > 0) &&
        createPortal(
          <button type="button" aria-label="Close" tabIndex={-1} className="scrim fixed inset-0 z-[19] animate-fade-in" onClick={() => setOpen(false)} />,
          document.body,
        )}
      {/* The dock: a floating glass capsule over the content (which scrolls under it). */}
      <nav
        aria-label="Main"
        data-testid={tablet ? 'tabbar-tablet' : undefined}
        className={cx('glass-bar absolute z-20 rounded-[32px]', pane ? '' : tablet ? 'left-1/2 w-[min(600px,calc(100%-32px))] -translate-x-1/2' : 'inset-x-3 mx-auto max-w-[600px]')}
        // On a tablet the bar sits at the foot of the left pane (pane: its left edge and width).
        style={pane ? { left: pane.left + 8, width: Math.max(0, pane.width - 16), bottom: 'calc(var(--sab) + 18px)' } : { bottom: 'calc(var(--sab) + 10px)' }}
      >
        {!tablet && (
          <div
            role="button"
            tabIndex={0}
            aria-label={open ? 'Close more places' : 'More places: drag up or tap'}
            aria-expanded={open}
            data-testid="tabbar-handle"
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setOpen((v) => !v))}
            className="absolute inset-x-0 -top-4 z-10 flex h-8 touch-none cursor-grab items-start justify-center"
          >
            {/* The handle: a white glass tab on the dock's top edge with a clear arrow (up while
                closed, down while open); it nudges until the drawer has been opened once. */}
            <span
              aria-hidden
              data-testid="tabbar-handle-arrow"
              className={cx('dock-handle grid h-6 w-12 place-items-center rounded-full text-text', !open && !seenDrawer && 'animate-nudge-up')}
            >
              <Icon as={open ? ChevronDown : ChevronUp} size={16} strokeWidth={2.4} />
            </span>
          </div>
        )}
        {/* The drawer: its own glass panel just above the dock. It slides and fades in with
            transform/opacity only (resizing a frosted panel re-blurs every frame and stutters). */}
        <div
          className="dock-drawer absolute inset-x-0 overflow-hidden rounded-[28px]"
          style={{
            bottom: 'calc(100% + 12px)',
            height: DRAWER_H,
            transform: `translate3d(0, ${Math.round((1 - Math.min(height / DRAWER_H, 1)) * 24)}px, 0) scale(${0.96 + 0.04 * Math.min(height / DRAWER_H, 1)})`,
            opacity: Math.min(height / DRAWER_H, 1),
            pointerEvents: open ? 'auto' : 'none',
            transformOrigin: '50% 100%',
            transition: drag.current ? 'none' : 'transform 380ms var(--lg-spring), opacity 220ms ease',
          }}
          aria-hidden={!open}
          data-testid="tabbar-drawer"
        >
          <div className="mx-auto grid max-w-[560px] grid-cols-5 gap-x-0.5 gap-y-1 px-2 pt-3">
            {drawerTabs.map((t) => (
              <button key={t} type="button" onClick={() => go(() => setTab(t))} className="pressable flex flex-col items-center gap-1.5 rounded-2xl py-2.5 text-text-2" tabIndex={open ? 0 : -1}>
                <span className="glass-ctl grid h-11 w-11 place-items-center rounded-[14px] text-text">
                  <Icon as={TAB_META[t].icon} size={20} />
                </span>
                <span className="max-w-full truncate px-0.5 text-[10.5px] font-medium">{TAB_META[t].label}</span>
              </button>
            ))}
            {MORE.map((m) => (
              <button key={m.id} type="button" onClick={() => go(m.open)} className="pressable flex flex-col items-center gap-1.5 rounded-2xl py-2.5 text-text-2" tabIndex={open ? 0 : -1}>
                <span className="glass-ctl grid h-11 w-11 place-items-center rounded-[14px] text-text">
                  <Icon as={m.icon} size={20} />
                </span>
                <span className="max-w-full truncate px-0.5 text-[10.5px] font-medium">{m.label}</span>
              </button>
            ))}
            <button type="button" onClick={() => go(() => setEditing(true), { remember: false })} className="pressable flex flex-col items-center gap-1.5 rounded-2xl py-2.5 text-text-2" tabIndex={open ? 0 : -1} data-testid="tabbar-edit">
              <span className="grid h-11 w-11 place-items-center rounded-[14px] border border-dashed border-line-strong text-text">
                <Icon as={Pencil} size={18} />
              </span>
              <span className="max-w-full truncate px-0.5 text-[10.5px] font-medium">Edit bar</span>
            </button>
          </div>
        </div>
        <div className="relative mx-auto flex h-16 max-w-[560px] items-stretch p-1.5">
          {/* The active tab's lens: one glass pill that slides to the tab you pick. */}
          <span
            aria-hidden
            data-testid="tabbar-indicator"
            className="pointer-events-none absolute inset-y-1.5 left-1.5 transition-[transform,opacity] duration-[450ms] ease-[cubic-bezier(.3,1.3,.5,1)]"
            style={{ width: `calc((100% - 12px) / ${Math.max(slots, 1)})`, transform: `translateX(${Math.max(activeIndex, 0) * 100}%)`, opacity: activeIndex < 0 ? 0 : 1 }}
          >
            <span className="dock-pill block h-full w-full rounded-full" />
          </span>
          {items.map((it) => {
            const active = tab === it.id;
            return (
              <button
                key={it.id}
                type="button"
                aria-label={`${it.label}${it.badge ? `, ${it.badge} new` : ''}`}
                aria-current={active ? 'page' : undefined}
                data-tour={it.id}
                onClick={() => {
                  setOpen(false);
                  setTab(it.id);
                }}
                className={cx('relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-150', active ? 'font-semibold text-text' : 'font-medium text-text-2')}
              >
                <span className={cx('relative transition-transform duration-300', active && '-translate-y-px scale-[1.08]')}>
                  <Icon as={it.icon} size={21} />
                  {it.badge > 0 && <TabBadge count={it.badge} />}
                </span>
                <span className="text-[10.5px]">{it.label}</span>
              </button>
            );
          })}
          {tablet && (
            <button
              type="button"
              aria-label={open ? 'Close more places' : 'More places'}
              aria-expanded={open}
              data-testid="tabbar-more"
              onClick={() => {
                tap('select');
                setOpen((v) => !v);
              }}
              className={cx('relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition-colors duration-150', open ? 'font-semibold text-text' : 'font-medium text-text-2')}
            >
              <Icon as={open ? ChevronDown : Ellipsis} size={21} />
              <span className="text-[10.5px]">More</span>
            </button>
          )}
        </div>
      </nav>
      <EditBarSheet open={editing} onClose={() => setEditing(false)} />
    </>
  );
}

/** A tab's unread count; it bumps when the count goes up. */
export function TabBadge({ count }) {
  const bump = useBump(count);
  return (
    <span
      key={bump.key}
      data-testid="tab-badge"
      className={cx('absolute -top-1.5 left-3.5 min-w-[18px] h-[18px] rounded-full bg-danger px-1 text-center text-[10px] font-bold leading-[18px] text-white', bump.className)}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
