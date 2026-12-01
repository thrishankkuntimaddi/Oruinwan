'use strict';

/**
 * Pages of the task list (GET /api/v2/tasks?limit=&cursor=).
 *
 * Without `limit` the list is whole, as before. With it the answer is one page plus
 * { hasMore, nextCursor, total }: pass `nextCursor` back as `cursor` for the next page.
 * The order is fixed (due date, priority, newest, then id), so pages never overlap
 * while nothing changes; a client merges pages by id anyway.
 */

const { httpError } = require('./tasks.shared');

const MAX_PAGE = 500;

const encodeCursor = (offset) => Buffer.from(`o:${offset}`).toString('base64url');

function decodeCursor(cursor) {
    const m = /^o:(\d{1,9})$/.exec(Buffer.from(String(cursor), 'base64url').toString());
    return m ? Number(m[1]) : null;
}

/** { limit, offset } for a paged request, or null for the whole list. */
function parsePaging({ limit, cursor } = {}) {
    if (limit === undefined || limit === null || limit === '') {
        if (cursor) throw httpError(400, 'cursor needs a limit');
        return null;
    }
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1) throw httpError(400, 'limit must be a positive whole number');
    let offset = 0;
    if (cursor !== undefined && cursor !== null && cursor !== '') {
        offset = decodeCursor(cursor);
        if (offset === null) throw httpError(400, 'Invalid cursor');
    }
    return { limit: Math.min(n, MAX_PAGE), offset };
}

/** Rows fetched with limit + 1 -> the page and how to get the next one. */
function pageOf(rows, paging, total) {
    const hasMore = rows.length > paging.limit;
    const items = hasMore ? rows.slice(0, paging.limit) : rows;
    return {
        items,
        hasMore,
        nextCursor: hasMore ? encodeCursor(paging.offset + paging.limit) : null,
        total,
    };
}

module.exports = { parsePaging, pageOf, encodeCursor, decodeCursor, MAX_PAGE };
