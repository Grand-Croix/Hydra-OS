'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { tier } = require('./tiers.cjs');

test('classifies core files', () => {
  assert.equal(tier('dhcp/hostname.ts'), 'core');
});

test('classifies workflow files', () => {
  assert.equal(tier('inference-benchmarks/inference-benchmarks.module.ts'), 'workflows');
});

test('maps svc files to features', () => {
  assert.equal(tier('dhcp/dhcp-manager.service.ts'), 'features');
});

test('rejects unclassified files', () => {
  assert.throws(() => tier('unknown/new-file.ts'), /Unclassified zone controller file/);
});
