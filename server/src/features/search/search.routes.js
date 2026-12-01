'use strict';

const express     = require('express');
const router      = express.Router();
const requireAuth = require('../../shared/middleware/auth');
const searchCtrl  = require('./search.controller');
const { requireWorkspaceAccess } = require('../../shared/utils/workspaceAccess');
const { userRateLimit } = require('../../shared/middleware/userRateLimit');

// Each search queries several collections: 60 a minute per person is far above typing speed.
const searchLimit = userRateLimit({ windowMs: 60_000, max: 60, message: 'Too many searches, slow down.' });

// Every search is scoped to a workspace the caller is an active member of.
const member = requireWorkspaceAccess({ from: (req) => req.query?.workspaceId });

router.get('/', requireAuth, searchLimit, member, searchCtrl.search);

router.get('/universal', requireAuth, searchLimit, member, searchCtrl.universalSearch);

router.get('/contacts', requireAuth, searchLimit, member, searchCtrl.searchContactsHandler);

module.exports = router;
