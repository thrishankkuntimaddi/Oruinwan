// @vitest-environment jsdom
/**
 * On a phone the broadcast picker sits above the message (side by side, the 320 px
 * picker left no room for the message on a 375 px screen).
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('@services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })) } }));

import BroadcastModal from '../BroadcastModal';

const realWidth = window.innerWidth;
afterEach(() => { window.innerWidth = realWidth; });

function body() {
    // The two panes' parent: the row/column that holds the picker and the message.
    const heading = screen.getByText('New Broadcast');
    const dialog = heading.closest('div[style*="max-width"]');
    return dialog.children[1];
}

describe('BroadcastModal layout', () => {
    it('stacks the picker over the message on a phone', async () => {
        window.innerWidth = 375;
        render(<BroadcastModal workspaceId="w1" onClose={() => {}} onSendBroadcast={() => {}} />);
        await waitFor(() => expect(body().style.flexDirection).toBe('column'));
        expect(body().children[0].style.width).not.toBe('320px');
    });

    it('keeps them side by side on a desktop', async () => {
        window.innerWidth = 1280;
        render(<BroadcastModal workspaceId="w1" onClose={() => {}} onSendBroadcast={() => {}} />);
        await waitFor(() => expect(body().style.flexDirection).toBe('row'));
        expect(body().children[0].style.width).toBe('320px');
    });
});
