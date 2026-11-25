import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The staff candidate table of the plugin guide must match the candidate type and the fields that the hub closes.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGE = read('content/extend/events-gates-and-host-services.mdx');
const CORE_POLICIES = read('../../packages/plugin-sdk/src/core-policies.ts');
const OPERATOR_AUDIENCE = read('../api/src/common/authz/operator-audience.ts');

const candidateFields = [
  ...(CORE_POLICIES.match(/export interface StaffCandidate \{([\s\S]*?)\n\}/)?.[1] ?? '').matchAll(/^\s+(\w+)\??:/gm),
].map((match) => match[1]);

const closedFields = [
  ...(
    OPERATOR_AUDIENCE.match(/export function staffCandidateFrom\([^)]*\): StaffCandidate \{([\s\S]*?)\n\}/)?.[1] ?? ''
  ).matchAll(/^\s+(\w+): (null|false),$/gm),
].map((match) => match[1]);

const rowOf = (field) => PAGE.split('\n').find((line) => line.startsWith(`| \`${field}\` `));

test('the candidate table has one row for each field of StaffCandidate', () => {
  assert.equal(candidateFields.length, 7);
  for (const field of candidateFields) {
    assert.ok(rowOf(field), `no table row for ${field}`);
  }
});

test('the page marks as closed exactly the fields that the hub sets to a literal', () => {
  assert.ok(closedFields.length > 0);
  for (const field of closedFields) {
    assert.ok(candidateFields.includes(field), `${field} is not a field of StaffCandidate`);
  }
  for (const field of candidateFields) {
    assert.equal(
      rowOf(field)?.includes('Always') ?? false,
      closedFields.includes(field),
      `the row of ${field} and the hub disagree on a closed value`,
    );
  }
});
