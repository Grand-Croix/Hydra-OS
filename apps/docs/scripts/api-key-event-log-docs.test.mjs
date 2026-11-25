import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The docs must match OrganizationApiKeysService, which records every key lifecycle change, own keys included.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGE = 'content/brokkr-api-authentication.mdx';
const SERVICE = '../api/src/organizations/api-keys/organization-api-keys.service.ts';
const SERVICE_USER_EVENTS = '../api/src/organizations/service-users/organization-service-users.events.ts';

const serviceUserKeys = (text) =>
  [...new Set([...text.matchAll(/(service-user\.[a-z-]+)/g)].map(([key]) => key))].sort();

test('the api-key service records a revocation row on every delete', () => {
  const service = read(SERVICE);
  const remove = service.split('async deleteApiKey(')[1];
  assert.match(remove, /this\.revokeOrganizationApiKey\(handle, \{[^}]*\}, API_KEY_REVOKED\)/);
  const revoke = service.split('async revokeOrganizationApiKey(')[1];
  assert.match(
    revoke,
    /recordInTransaction\(tx, \{\s*\.\.\.buildContextEventWrite\(this\.contextService, \{ \.\.\.event/,
  );
});

test('no docs page says deleting your own key is left out of the event log', () => {
  assert.doesNotMatch(read(PAGE), /deleting your own key is not (written|recorded|logged)/i);
});

test('the manage keys section says own-key changes are recorded', () => {
  const section = read(PAGE).split('### Manage keys')[1].split('\n### ')[0];
  assert.match(section, /`api-key\.revoked`/);
  assert.match(section, /whether the key is yours or another member's/);
});

test('the service users section lists exactly the service-user event keys', () => {
  const recorded = serviceUserKeys(read(SERVICE_USER_EVENTS));
  const section = read(PAGE).split('### Service users')[1].split('\n### ')[0];
  assert.ok(recorded.length > 0);
  assert.deepEqual(serviceUserKeys(section), recorded);
});
