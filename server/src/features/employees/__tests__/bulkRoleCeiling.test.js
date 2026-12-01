'use strict';

/**
 * A spreadsheet import cannot hand out a role above the importer's own: an admin's sheet
 * asking for another admin is refused for that row, as it is for a single invite.
 */

const XLSX = require('xlsx');

jest.mock('../../../identity/queries/org', () => ({
    companies: { findOne: jest.fn(async () => ({ _id: 'co1', name: 'Acme' })) },
    departments: { find: jest.fn(async () => []) },
}));
jest.mock('../../../identity', () => ({ users: { findByEmail: jest.fn(async () => null) } }));
jest.mock('../../../identity/queries/auth', () => ({ invites: {} }));
jest.mock('../../../../utils/sendEmail', () => jest.fn(async () => {}));
jest.mock('../../../../utils/historyLogger', () => ({ logAction: jest.fn(async () => {}) }));

const identity = require('../../../identity');
const { bulkOnboardEmployees, getBulkJobStatus } = require('../employee.service');

function sheet(rows) {
    const ws = XLSX.utils.aoa_to_sheet([['Name', 'Email', 'Phone', 'Role', 'Department'], ...rows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'People');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

async function finished(jobId) {
    for (let i = 0; i < 50; i++) {
        const job = getBulkJobStatus(jobId, 'co1');
        if (job.status === 'done') return job;
        await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('job did not finish');
}

test('an admin importing another admin gets an error for that row and no account is made', async () => {
    const { jobId } = await bulkOnboardEmployees({
        companyId: 'co1', requesterRole: 'admin', invitedBy: 'u1',
        fileBuffer: sheet([['Eve', 'eve@acme.io', '', 'admin', '']]),
    });
    const job = await finished(jobId);
    expect(job.created).toBe(0);
    expect(job.errors).toEqual([expect.objectContaining({ email: 'eve@acme.io' })]);
    expect(identity.users.findByEmail).not.toHaveBeenCalled();
});

test('an unknown role is reported by its own name before it falls back to member', async () => {
    const { jobId } = await bulkOnboardEmployees({
        companyId: 'co1', requesterRole: 'member', invitedBy: 'u1',
        fileBuffer: sheet([['Max', 'max@acme.io', '', 'wizard', '']]),
    });
    const job = await finished(jobId);
    expect(job.warnings).toEqual([expect.objectContaining({ warning: expect.stringContaining("'wizard'") })]);
    // A plain member may not invite anyone, so even the fallback is refused.
    expect(job.errors).toHaveLength(1);
});
