'use strict';

/**
 * Whoever registers a company owns it. The role they pick on the form ("PA", "CTO" typed in
 * as Other) is kept as their job title; before, it became their company role, an unknown
 * value that left the founder without owner rights.
 */

jest.mock('../../../identity', () => ({ users: { findByEmail: jest.fn(async () => null) } }));
jest.mock('../../../identity/queries/org', () => ({
    userIdsByAnyEmail: jest.fn(async () => []),
    users: { findOne: jest.fn(async () => null) },
    companies: { findOne: jest.fn(async () => null) },
    insert: jest.fn(async (entity, obj) => ({ ...obj, _id: entity === 'companies' ? 'c1' : 'u1' })),
    addUserEmail: jest.fn(async () => {}),
    addCompanyAdmin: jest.fn(async () => {}),
}));
jest.mock('../../../shared/postgres', () => ({ withTransaction: async (fn) => fn({}) }));
jest.mock('../../channels/channel.model.js', () => ({}));
jest.mock('../../../../utils/sendEmail', () => jest.fn(async () => {}));
jest.mock('../../../../utils/historyLogger', () => ({ logAction: jest.fn(async () => {}) }));
jest.mock('../../../modules/conversations/conversationKeys.service', () => ({}));
jest.mock('../signupProof', () => ({ assertSignupContactsVerified: jest.fn(async () => {}) }));
jest.mock('bcryptjs', () => ({ hash: jest.fn(async () => 'hash') }));

const org = require('../../../identity/queries/org');
const { registerCompany } = require('../registration.service');

const base = { companyName: 'Acme', adminName: 'Ada', adminEmail: 'ada@acme.io', adminPassword: 'pw-123456' };
const ownerRow = () => org.insert.mock.calls.find(([entity]) => entity === 'users')[1];

beforeEach(() => jest.clearAllMocks());

test.each([
    ['Owner', null],
    ['PA', 'PA'],
    ['CTO', 'CTO'],
    [undefined, null],
])('picking %s still makes the registrant the owner (job title %s)', async (role, jobTitle) => {
    await registerCompany({ ...base, role });
    expect(ownerRow()).toMatchObject({ companyRole: 'owner', jobTitle });
    expect(org.addCompanyAdmin).toHaveBeenCalledWith('c1', 'u1', 'owner', expect.anything());
});
