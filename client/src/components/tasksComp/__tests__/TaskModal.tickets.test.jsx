// @vitest-environment jsdom
/**
 * Filing tickets: the create/edit dialog sets the type (task / bug / epic) and
 * labels, and both reach onAddTask / onUpdateTask.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const showToast = vi.fn();
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showToast }) }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'me' } }) }));
vi.mock('@services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { members: [] } })) } }));

import TaskModal from '../TaskModal';

beforeEach(() => vi.clearAllMocks());

const addLabel = (text) => {
    const input = screen.getByLabelText('Labels');
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });
};

describe('TaskModal tickets', () => {
    it('files a bug with labels', async () => {
        const onAddTask = vi.fn().mockResolvedValue([{ id: 't1' }]);
        render(<TaskModal onClose={vi.fn()} onAddTask={onAddTask} />);

        fireEvent.change(screen.getByPlaceholderText('Task title…'), { target: { value: 'Login button does nothing' } });
        fireEvent.click(screen.getByRole('radio', { name: /Bug/ }));
        addLabel('frontend, Customer reported');
        addLabel('FRONTEND'); // same label, other case: ignored
        expect(screen.getByRole('button', { name: 'Remove label frontend' })).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: /Create Task/ }));
        await waitFor(() => expect(onAddTask).toHaveBeenCalled());
        expect(onAddTask.mock.calls[0][0]).toMatchObject({
            title: 'Login button does nothing',
            type: 'bug',
            labels: ['frontend', 'Customer reported'],
        });
    });

    it('keeps a label still being typed when saving', async () => {
        const onAddTask = vi.fn().mockResolvedValue([{ id: 't1' }]);
        render(<TaskModal onClose={vi.fn()} onAddTask={onAddTask} />);
        fireEvent.change(screen.getByPlaceholderText('Task title…'), { target: { value: 'x' } });
        fireEvent.change(screen.getByLabelText('Labels'), { target: { value: 'infra' } });
        fireEvent.click(screen.getByRole('button', { name: /Create Task/ }));
        await waitFor(() => expect(onAddTask).toHaveBeenCalled());
        expect(onAddTask.mock.calls[0][0].labels).toEqual(['infra']);
    });

    it('edits the type of an existing task, but never of a subtask', async () => {
        const onUpdateTask = vi.fn().mockResolvedValue({});
        const { unmount } = render(<TaskModal onClose={vi.fn()} onUpdateTask={onUpdateTask}
            initialData={{ id: 't1', title: 'Old', status: 'todo', priority: 'medium', issueType: 'task', labels: ['api'] }} />);
        fireEvent.click(screen.getByRole('radio', { name: /Epic/ }));
        fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
        await waitFor(() => expect(onUpdateTask).toHaveBeenCalled());
        expect(onUpdateTask.mock.calls[0][1]).toMatchObject({ type: 'epic', labels: ['api'] });
        unmount();

        render(<TaskModal onClose={vi.fn()} onUpdateTask={onUpdateTask}
            initialData={{ id: 's1', title: 'Child', status: 'todo', priority: 'medium', issueType: 'subtask', isSubtask: true }} />);
        expect(screen.queryByRole('radiogroup', { name: 'Type' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
        await waitFor(() => expect(onUpdateTask).toHaveBeenCalledTimes(2));
        expect(onUpdateTask.mock.calls[1][1].type).toBeUndefined();
    });

    it('refuses an over-long label', () => {
        render(<TaskModal onClose={vi.fn()} onAddTask={vi.fn()} />);
        addLabel('x'.repeat(41));
        expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/at most 40/), 'error');
        expect(screen.queryByRole('button', { name: /Remove label/ })).toBeNull();
    });
});
