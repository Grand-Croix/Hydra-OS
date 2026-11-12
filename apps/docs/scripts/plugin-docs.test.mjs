// proves plugin docs pages get namespaced slugs and sections, a landing page from index.mdx, and a search key per page.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

import {
  collectPluginDocs,
  createCollectionTracker,
  escapeGlob,
  parseFrontmatter,
  pluginDocsModule,
  pluginSearchTexts,
} from '../plugin-docs.ts';

const root = mkdtempSync(join(tmpdir(), 'plugin-docs-'));
after(() => rmSync(root, { recursive: true, force: true }));

function pluginDir(name, files) {
  const dir = join(root, name);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), body);
  }
  return dir;
}

const page = (title, extra = '') => `---\ntitle: '${title}'\n${extra}---\nBody\n`;

test('frontmatter parses flat fields and strips quotes', () => {
  assert.deepEqual(parseFrontmatter(`---\ntitle: 'Hello'\norder: 3\ndescription: "A thing"\n---\nx`), {
    title: 'Hello',
    order: 3,
    description: 'A thing',
  });
  assert.deepEqual(parseFrontmatter(`---\norder: 2 # position\ntitle: 'It''s'\n---\nx`), { order: 2, title: "It's" });
  assert.deepEqual(parseFrontmatter('no frontmatter'), {});
});

test('frontmatter that is not a mapping parses to an empty object', () => {
  assert.deepEqual(parseFrontmatter('---\n- a\n- b\n---\nx'), {});
  assert.deepEqual(parseFrontmatter('---\njust text\n---\nx'), {});
  assert.deepEqual(parseFrontmatter('---\nnull\n---\nx'), {});
});

test('invalid frontmatter yaml is wrapped with the plugin id and file', () => {
  const dir = pluginDir('broken', { 'guides/bad.mdx': '---\ntitle: [unclosed\n---\nBody\n' });
  assert.throws(
    () => collectPluginDocs([{ id: 'broken', label: 'B', dir }]),
    /broken: guides\/bad\.mdx has invalid frontmatter: /,
  );
});

test('a title that is empty or not a string is refused', () => {
  ['title: 5\n', "title: ''\n", 'title: [a]\n', '- a\n'].forEach((fm, i) => {
    const dir = pluginDir(`badtitle${i}`, { 'a.mdx': `---\n${fm}---\nBody\n` });
    assert.throws(
      () => collectPluginDocs([{ id: `badtitle${i}`, label: 'B', dir }]),
      /has no title in its frontmatter \(the title must be a string\)/,
    );
  });
});

test('description and order fall back when missing, and a non-numeric order is refused', () => {
  const dir = pluginDir('fallback', {
    'a.mdx': page('A', 'description: 5\n'),
    'b.mdx': page('B'),
  });
  const { pages } = collectPluginDocs([{ id: 'fallback', label: 'F', dir }]);
  assert.deepEqual(
    pages.map(({ title, description, order }) => ({ title, description, order })),
    [
      { title: 'A', description: '', order: 999 },
      { title: 'B', description: '', order: 999 },
    ],
  );
  ['order: "2"\n', 'order: .nan\n'].forEach((fm, i) => {
    const bad = pluginDir(`badorder${i}`, { 'a.mdx': page('A', fm) });
    assert.throws(
      () => collectPluginDocs([{ id: `badorder${i}`, label: 'B', dir: bad }]),
      /has an invalid order in its frontmatter \(the order must be a number\)/,
    );
  });
});

test('an empty order falls back to 999 the way core pages do', () => {
  const dir = pluginDir('nullorder', { 'a.mdx': page('A', 'order:\n') });
  const { pages } = collectPluginDocs([{ id: 'nullorder', label: 'N', dir }]);
  assert.equal(pages[0].order, 999);
});

test('pages land under plugins/<id>/ with index as the landing page', () => {
  const dir = pluginDir('acme', {
    'index.mdx': page('Acme', 'order: 1\n'),
    'guides/setup.mdx': page('Setup', 'description: Set it up\norder: 2\n'),
    'notes.txt': 'ignored',
  });
  const collected = collectPluginDocs([{ id: 'acme', label: 'Acme Widgets', dir }]);

  assert.deepEqual(
    collected.pages
      .map(({ slug, section, order, file }) => ({ slug, section, order, file }))
      .sort((a, b) => a.order - b.order),
    [
      { slug: 'plugins/acme', section: 'plugin-acme', order: 1, file: 'plugins/acme/index.mdx' },
      { slug: 'plugins/acme/guides/setup', section: 'plugin-acme', order: 2, file: 'plugins/acme/guides/setup.mdx' },
    ],
  );
  assert.deepEqual(collected.sections, [{ key: 'plugin-acme', label: 'Acme Widgets' }]);
});

test('a plugin with no pages gets no section, and a page without a title is refused', () => {
  const empty = pluginDir('empty', { 'readme.txt': 'x' });
  assert.deepEqual(collectPluginDocs([{ id: 'empty', label: 'Empty', dir: empty }]), { sections: [], pages: [] });

  const untitled = pluginDir('untitled', { 'a.mdx': '---\ndescription: none\n---\nBody\n' });
  assert.throws(
    () => collectPluginDocs([{ id: 'untitled', label: 'U', dir: untitled }]),
    /untitled: a\.mdx has no title/,
  );
});

test('the virtual module lazy-imports each page and the search texts are keyed by file', () => {
  const dir = pluginDir('mod', { 'index.mdx': page('Mod') });
  const collected = collectPluginDocs([{ id: 'mod', label: 'Mod', dir }]);

  const source = pluginDocsModule(collected);
  assert.match(source, /export const pluginDocSections=\[\{"key":"plugin-mod","label":"Mod"\}\]/);
  assert.ok(source.includes(`load:()=>import(${JSON.stringify(join(dir, 'index.mdx'))})`));
  assert.deepEqual(Object.keys(pluginSearchTexts(collected)), ['plugins/mod/index.mdx']);
});

test('escapeGlob escapes glob metacharacters and leaves an ordinary path alone', () => {
  assert.equal(escapeGlob('/work/plugins/acme-docs/docs'), '/work/plugins/acme-docs/docs');
  assert.equal(escapeGlob('/work/(a)[b]{c}/d*e?f!g+h@i'), '/work/\\(a\\)\\[b\\]\\{c\\}/d\\*e\\?f\\!g\\+h\\@i');
});

test('the collection tracker latches a failure and clears it on the next good collection', () => {
  const dir = pluginDir('tracked', { 'a.mdx': '---\ndescription: none\n---\nBody\n' });
  const tracker = createCollectionTracker();
  const source = { id: 'tracked', label: 'T', dir };

  assert.equal(tracker.hasFailed(), false);
  assert.throws(() => tracker.collect([source]), /has no title/);
  assert.equal(tracker.hasFailed(), true);

  writeFileSync(join(dir, 'a.mdx'), page('A'));
  assert.equal(tracker.collect([source]).pages.length, 1);
  assert.equal(tracker.hasFailed(), false);
});
