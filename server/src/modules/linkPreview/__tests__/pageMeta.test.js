'use strict';

const { execFileSync } = require('child_process');
const path = require('path');

// The HTML parser is ESM-only and Jest cannot import() it, so the pages are read by plain Node.
const SCRIPT = `
  const { readPageMeta } = require(${JSON.stringify(path.join(__dirname, '../pageMeta.js'))});
  const pages = JSON.parse(require('fs').readFileSync(0, 'utf8'));
  Promise.all(pages.map(readPageMeta)).then((r) => process.stdout.write(JSON.stringify(r)));
`;
const read = (...pages) => JSON.parse(execFileSync(process.execPath, ['-e', SCRIPT], { input: JSON.stringify(pages) }));

describe('link preview page metadata', () => {
  test('Open Graph tags win over Twitter tags and plain HTML', () => {
    const [meta] = read(`<head><title>Plain</title><meta name="description" content="plain">
      <meta name="twitter:title" content="Tw"><meta property="og:title" content="A &amp; B">
      <meta property="OG:Description" content="og text"><meta property="og:site_name" content="Site">
      <meta property="og:image" content="/one.png"><meta property="og:image" content="/two.png"></head>`);
    expect(meta).toEqual({ title: 'A & B', description: 'og text', image: '/one.png', site: 'Site' });
  });

  test('falls back to the first title, the meta description and the first web image', () => {
    const [meta] = read(`<title>Page &lt;1&gt;</title><meta name="description" content="about">
      <svg><title>icon</title></svg><img src="data:image/png;base64,AA"><img src="https://x.test/a.jpg?w=1">`);
    expect(meta).toEqual({ title: 'Page <1>', description: 'about', image: 'https://x.test/a.jpg?w=1', site: '' });
  });

  test('tags inside comments and scripts are ignored', () => {
    const [meta] = read('<!-- <meta property="og:title" content="no"> --><script>"<title>no</title>"</script><title>yes</title>');
    expect(meta.title).toBe('yes');
  });

  test('empty, broken and hostile pages do not throw', () => {
    const none = { title: '', description: '', image: '', site: '' };
    const [empty, broken, surrogates, nested] = read('', '<meta property="og:title" content="x', '&#xDC00;&#xDC00;\uDC00\uDC00', '<div>'.repeat(50000));
    expect([empty, broken, surrogates, nested]).toEqual([none, none, none, none]);
  });

  test('a deeply nested 1 MB page is cut short, keeping the tags already read', () => {
    const started = Date.now();
    const [meta] = read(`<title>deep</title>${'<div><p title=x>'.repeat(65000)}<meta property="og:title" content="late">`);
    expect(meta.title).toBe('deep');
    expect(Date.now() - started).toBeLessThan(2000); // took over 3 s without the depth limit
  });

  test('tags split across read chunks are still found', () => {
    const [meta] = read(`<title>t</title>${' '.repeat(16 * 1024 - 30)}<meta property="og:title" content="split across">`);
    expect(meta.title).toBe('split across');
  });
});
