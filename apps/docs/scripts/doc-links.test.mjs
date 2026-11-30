// proves every internal docs link lands on a live page and every old slug in `redirectFrom` still answers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mdxFiles, parseFrontmatter } from '../plugin-docs.ts';

const content = join(dirname(fileURLToPath(import.meta.url)), '../content');
const pages = mdxFiles(content).map((file) => {
  const source = readFileSync(file, 'utf8');
  const fm = parseFrontmatter(source);
  const rel = relative(content, file);
  return { rel, source, slug: fm.slug ?? rel.replace(/\.mdx$/, ''), redirectFrom: fm.redirectFrom ?? [] };
});
const slugs = new Set(pages.map((p) => p.slug));
const redirects = pages.flatMap((p) => p.redirectFrom);
const LINK = /\]\(\/([^)#?\s]*)/g;

test('a redirect slug is unique and never shadows a live page', () => {
  assert.equal(new Set(redirects).size, redirects.length);
  for (const old of redirects) assert.ok(!slugs.has(old), `${old} is both a redirect and a page`);
});

test('every internal link points at a live page, not at a redirect', () => {
  for (const { rel, source } of pages) {
    for (const [, target] of source.matchAll(LINK)) {
      assert.ok(slugs.has(target), `${rel} links to /${target}, which is no page`);
    }
  }
});
