import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The docs must match the inventory `filters` promise in the api-client schema, which the service implements.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGES = ['content/brokkr-api-inventory.mdx', 'content/brokkr-api-overview.mdx', 'content/api/cli.mdx'];
const LAST_WINS = [/last (occurrence|value) wins/i, /keep only the last value/i, /pass each field once/i];

test('the inventory filters schema promises OR-combined repeated fields', () => {
  assert.match(read('../../packages/api-client/src/schemas/inventory.ts'), /Repeating a field OR-combines values/);
});

test('no docs page says inventory keeps only the last value of a repeated field', () => {
  for (const page of PAGES) {
    const text = read(page);
    for (const stale of LAST_WINS) assert.doesNotMatch(text, stale, page);
  }
});

test('the inventory page says repeating a field OR-combines its values', () => {
  const section = read('content/brokkr-api-inventory.mdx').split('## List and filter listings')[1].split('\n## ')[0];
  assert.match(section, /Repeating a field OR-combines its values/);
});
