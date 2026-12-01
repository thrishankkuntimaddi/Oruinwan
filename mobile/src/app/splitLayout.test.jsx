// Tablets, like WhatsApp: every tab but AI shows its own screen on the left and what you open on
// the right; the divider between them resizes the left side (remembered), and the tab bar sits
// at the foot of the left pane.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { clampListWidth, isSplit, setListWidth, splitsTab, useLayout, LIST_MIN } from './layout.js';
import { prefs } from '../native/storage.js';
import { PaneDivider } from './Shell.jsx';
import { TabBar } from './TabBar.jsx';
import { markPane, useNav } from './nav.js';

const tablet = { kind: 'split', wide: false, split: true, width: 1280, height: 800 };

beforeEach(() => {
  localStorage.clear();
  useLayout.setState({ ...tablet, listPref: null });
});
afterEach(cleanup);

describe('which tabs show two panes', () => {
  it('on tablets, every tab but AI; on wide windows, only the list tabs', () => {
    for (const t of ['home', 'chats', 'tasks', 'files', 'huddles', 'knowledge']) expect(splitsTab('split', t)).toBe(true);
    expect(splitsTab('split', 'ai')).toBe(false);
    expect(splitsTab('wide', 'chats')).toBe(true);
    expect(splitsTab('wide', 'files')).toBe(false);
    expect(splitsTab('phone', 'chats')).toBe(false);
  });
  it('opening something from Files on a tablet replaces what is open on the right', () => {
    expect(isSplit('files')).toBe(true);
    useNav.setState({ tab: 'files', stacks: { ...useNav.getState().stacks, files: [] } });
    markPane('files', 'list');
    useNav.getState().push('settings');
    markPane('files', 'list'); // a tap on the left side again
    useNav.getState().push('saved');
    expect(useNav.getState().stacks.files.map((r) => r.name)).toEqual(['saved']);
  });
});

describe('the list width', () => {
  it('stays between a phone list and leaving the open item 360 px', () => {
    expect(clampListWidth(100, 1280)).toBe(LIST_MIN);
    expect(clampListWidth(500, 1280)).toBe(500);
    expect(clampListWidth(1200, 1280)).toBe(768); // 60% of the window
    expect(clampListWidth(600, 800)).toBe(440); // the open item keeps 360 px
  });
  it('is remembered on the device, and null resets it', () => {
    setListWidth(520);
    expect(useLayout.getState().listPref).toBe(520);
    expect(Number(prefs.get('split.listWidth'))).toBe(520);
    setListWidth(null);
    expect(useLayout.getState().listPref).toBe(null);
  });
});

describe('the divider', () => {
  it('drags the list wider, saving the width when released', () => {
    render(<PaneDivider width={400} />);
    const bar = screen.getByTestId('pane-divider');
    expect(bar.getAttribute('role')).toBe('separator');
    fireEvent.pointerDown(bar, { clientX: 400, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 480, pointerId: 1 });
    expect(useLayout.getState().listPref).toBe(480);
    expect(prefs.get('split.listWidth')).toBe(null); // not saved mid-drag
    fireEvent.pointerUp(bar, { pointerId: 1 });
    expect(Number(prefs.get('split.listWidth'))).toBe(480);
  });
  it('arrow keys resize it and a double tap resets it', () => {
    render(<PaneDivider width={400} />);
    const bar = screen.getByTestId('pane-divider');
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    expect(useLayout.getState().listPref).toBe(424);
    fireEvent.keyDown(bar, { key: 'ArrowLeft' });
    expect(useLayout.getState().listPref).toBe(376);
    fireEvent.doubleClick(bar);
    expect(useLayout.getState().listPref).toBe(null);
  });
});

it('the tab bar sits at the foot of the left pane', () => {
  render(<TabBar pane={{ left: 10, width: 420 }} />);
  const bar = screen.getByRole('navigation', { name: 'Main' });
  expect(bar.style.left).toBe('18px');
  expect(bar.style.width).toBe('404px');
});
