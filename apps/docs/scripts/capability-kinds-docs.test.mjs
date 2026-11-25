// proves that the grants page names each capability kind of the SDK.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');

test('the grants page names each capability kind', () => {
  const match = /CAPABILITY_KINDS = \[([^\]]+)\] as const/.exec(read('packages/plugin-sdk/src/capabilities.ts'));
  assert.ok(match, 'CAPABILITY_KINDS not found');
  const kinds = match[1].split(',').map((kind) => kind.trim().replace(/'/g, ''));
  assert.ok(kinds.length >= 4);
  const page = read('apps/docs/content/extend/installing-plugins.mdx');
  for (const kind of kinds) assert.ok(page.includes(`\`${kind}:`), `the grants page does not show a ${kind}: item`);
});
