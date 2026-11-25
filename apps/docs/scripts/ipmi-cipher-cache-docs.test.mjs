import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The docs must match the zone controller cipher resolver, which negative-caches a total detection failure.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGES = ['content/infrastructure/out-of-band.mdx', 'content/self-host/configuration-reference.mdx'];
const CIPHER = '../zctrl/src/oob/ipmi/cipher.ts';
const IPMI_CONFIG = '../zctrl/src/oob/ipmi/ipmi.config.ts';
const NEVER_CACHED = [/failed detection is never cached/i, /failed detection is not cached/i];
const failureTtlDefault = () => read(IPMI_CONFIG).match(/envInt\(env, 'IPMI_BMC_CIPHER_FAILURE_TTL', (\d+)\)/)[1];

test('the zone controller negative-caches the cipher key when every probe fails', () => {
  const write = read(CIPHER).split('async function writeNegativeCache(')[1].split('\nasync function ')[0];
  assert.match(write, /ttlOrNone\(cfg\.ttlBmcCipherFailure\)/);
  assert.match(write, /redis\.set\(key, CIPHER_FAILED, ttl, jobId\)/);
});

test('a negative-cache hit returns without re-probing the BMC', () => {
  const resolve = read(CIPHER).split('export async function resolveCipher(')[1].split('\nexport async function ')[0];
  const backoff = resolve.split('if (cached.failed) {')[1].split('\n    }')[0];
  assert.match(backoff, /return \{ found: false, cipher: null \}/);
  assert.ok(resolve.indexOf('if (cached.failed) {') < resolve.indexOf('await detectCipher(device'));
});

test('no docs page claims a failed cipher detection is never cached', () => {
  for (const page of PAGES) {
    for (const stale of NEVER_CACHED) assert.doesNotMatch(read(page), stale, page);
  }
});

test('the out-of-band page says a failed detection backs off instead of re-probing', () => {
  const section = read('content/infrastructure/out-of-band.mdx').split('## The IPMI stack')[1].split('\n## ')[0];
  assert.match(section, /\*\*Cipher-suite auto-detection\.\*\*[^\n]*backs off instead of re-probing/);
  assert.match(section, /IPMI_BMC_CIPHER_FAILURE_TTL/);
  assert.match(section, new RegExp(`caches that failure for ${failureTtlDefault()} s`));
});

test('the configuration reference documents the backoff default the zone controller config applies', () => {
  const fallback = failureTtlDefault();
  const row = read('content/self-host/configuration-reference.mdx')
    .split('\n')
    .find((line) => line.includes('`IPMI_BMC_CIPHER_FAILURE_TTL`'));
  assert.ok(row, 'configuration-reference.mdx has no IPMI_BMC_CIPHER_FAILURE_TTL row');
  assert.match(row, new RegExp(`\\\`${fallback}\\\``));
});
