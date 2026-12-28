'use strict';

// htmlparser2 is ESM-only, so it is loaded with import() on first use.
let parserModule;
const loadParser = () => (parserModule ??= import('htmlparser2'));

const IMAGE_FILE = /^https?:\/\/[^?#]+\.(?:apng|avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#]|$)/i;

// The parser slows down sharply on deeply nested tags, so a hostile page could hold up the
// server. Real pages nest far less than this; past it, what was read so far is used.
const MAX_DEPTH = 1000;
const CHUNK_CHARS = 16 * 1024;

/**
 * The title, description, image and site name a page gives for link previews: Open Graph
 * tags first, then Twitter tags, then the plain <title>, meta description and first image.
 * Values are page-supplied and untrusted; the caller checks the image URL.
 */
async function readPageMeta(html) {
    const { Parser } = await loadParser();
    const tags = new Map();
    let title = '';
    let titleState = 'none'; // none | open | done: only the first <title> counts (SVGs have them too)
    let firstImage = '';
    let depth = 0;

    const parser = new Parser({
        onopentag(name, attribs) {
            depth += 1;
            if (name === 'meta') {
                const key = (attribs.property || attribs.name || '').toLowerCase();
                const content = attribs.content || attribs.value;
                if (!key || !content) return;
                // A page may list several images, best first; for anything else the last tag wins.
                if (key.includes('image') && tags.has(key)) return;
                tags.set(key, content);
            } else if (name === 'title' && titleState === 'none') {
                titleState = 'open';
            } else if (name === 'img' && !firstImage && IMAGE_FILE.test(attribs.src || '')) {
                firstImage = attribs.src;
            }
        },
        ontext(text) {
            if (titleState === 'open') title += text;
        },
        onclosetag(name) {
            depth -= 1;
            if (name === 'title' && titleState === 'open') titleState = 'done';
        },
    });
    for (let i = 0; i < html.length && depth <= MAX_DEPTH; i += CHUNK_CHARS) {
        parser.write(html.slice(i, i + CHUNK_CHARS));
    }
    if (depth <= MAX_DEPTH) parser.end();

    const first = (...keys) => keys.map((key) => tags.get(key)).find(Boolean) || '';
    return {
        title: first('og:title') || title || first('title', 'twitter:title'),
        description: first('og:description', 'description', 'twitter:description'),
        image: first('og:image:secure_url', 'og:image', 'og:image:url') || firstImage
            || first('twitter:image', 'twitter:image:src'),
        site: first('og:site_name', 'twitter:site'),
    };
}

module.exports = { readPageMeta };
