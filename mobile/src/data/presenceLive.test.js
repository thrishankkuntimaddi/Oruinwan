// Live presence patches one person in the cached people list instead of refetching everyone.
import { describe, it, expect, beforeEach } from 'vitest';
import { applyPresence, nextPresence } from './presenceLive.js';
import { clearQueries, getQueryData, setQueryData } from './query.js';

beforeEach(() => clearQueries());

describe('nextPresence', () => {
  it('maps server statuses and keeps a chosen Do not disturb unless offline', () => {
    expect(nextPresence('offline', 'active')).toBe('active');
    expect(nextPresence('active', 'away')).toBe('away');
    expect(nextPresence('active', 'idle')).toBe('away');
    expect(nextPresence('away', 'offline')).toBe('offline');
    expect(nextPresence('dnd', 'active')).toBe('dnd');
    expect(nextPresence('dnd', 'offline')).toBe('offline');
    expect(nextPresence('active', 'something-new')).toBe('active');
  });
});

describe('applyPresence', () => {
  const people = () => [{ id: 'u1', name: 'Ana', presence: 'active' }, { id: 'u2', name: 'Ben', presence: 'offline' }];

  it('changes only that person', () => {
    setQueryData('members:w1', people());
    applyPresence('w1', { userId: 'u2', status: 'active' });
    expect(getQueryData('members:w1')).toEqual([{ id: 'u1', name: 'Ana', presence: 'active' }, { id: 'u2', name: 'Ben', presence: 'active' }]);
  });

  it('writes nothing when the list is not loaded or nothing changes', () => {
    applyPresence('w1', { userId: 'u2', status: 'active' });
    expect(getQueryData('members:w1')).toBeUndefined();
    const list = people();
    setQueryData('members:w1', list);
    applyPresence('w1', { userId: 'u1', status: 'active' });
    expect(getQueryData('members:w1')).toBe(list);
    applyPresence('w1', { userId: 'ghost', status: 'away' });
    expect(getQueryData('members:w1')).toBe(list);
  });
});
