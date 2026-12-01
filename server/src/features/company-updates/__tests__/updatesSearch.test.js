'use strict';

/** Searching announcements matches the text literally: a crafted pattern can't stall the database. */

const chain = (rows) => { const c = { sort: () => c, skip: () => c, limit: () => c, populate: () => c, select: () => c, lean: async () => rows, then: (ok, ko) => Promise.resolve(rows).then(ok, ko) }; return c; };

jest.mock('../../../../models/Update', () => ({ find: jest.fn(() => chain([])), countDocuments: jest.fn(async () => 0) }));
jest.mock('../../../identity/queries/org', () => ({}));
jest.mock('../../../identity/hydrate', () => ({ hydrate: jest.fn(async (d) => d) }));

const Update = require('../../../../models/Update');
const { getUpdates } = require('../updates.service');

test('a regex-looking search is escaped, and a bad page is page 1', async () => {
  const out = await getUpdates('c1', { search: '(a+)+$', page: 'abc' });
  const rx = Update.find.mock.calls[0][0].$or[0].message;
  expect(rx.source).toBe('\\(a\\+\\)\\+\\$');
  expect('(a+)+$').toMatch(rx);
  expect(out.page).toBe(1);
});
