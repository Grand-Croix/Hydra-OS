import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The docs must match DeviceSecretService, which logs a system-actor dispatch instead of persisting a DISPATCH row.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGE = 'content/security/secrets-and-device-tokens.mdx';
const SERVICE = '../api/src/device-secret/device-secret.service.ts';

test('the device-secret service logs a system-actor dispatch instead of auditing it', () => {
  const dispatch = read(SERVICE).split('async getCurrentSealedByKind(')[1];
  assert.match(dispatch, /if \(actor\.type === DeviceSecretActorType\.SYSTEM\) \{\s*this\.logger\.log\(/);
});

test('no docs page promises a DISPATCH row for every dispatch', () => {
  assert.doesNotMatch(read(PAGE), /audit event for (each|every) dispatch/i);
});

test('the reveal-flow page says system dispatches reach the hub log and not the audit trail', () => {
  const section = read(PAGE).split('## The audited reveal flow')[1].split('\n## ')[0];
  assert.match(section, /runs as the system actor/);
  assert.match(section, /hub log instead of the audit trail/);
  assert.match(section, /health-check sweep/);
});
