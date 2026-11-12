import assert from 'node:assert/strict';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';

import { mintDevBootstrap, ReplayGuard, verifyAndConsumeDevJwt, verifyDevJwt } from './bootstrap.js';

const NOW = 1_700_000_000;
const ca = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const otherCa = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function mint(ttlSeconds = 3600): string {
  return mintDevBootstrap({
    server: 'hub:443',
    stack: 'stack-1',
    rentalId: 'host-1',
    role: 'app',
    caTrustAnchorPEM: ca.publicKey,
    signingKeyPem: ca.privateKey,
    ttlSeconds,
    now: NOW,
  }).jwt;
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function signed(header: unknown, claims: unknown, key = ca.privateKey): string {
  const data = `${b64url(header)}.${b64url(claims)}`;
  return `${data}.${createSign('RSA-SHA256').update(data).sign(key).toString('base64url')}`;
}

const validClaims = { iss: 'brokkr-stacks', sub: 'host-1', stack: 'stack-1', jti: 'j1', iat: NOW, exp: NOW + 60 };

test('verifyDevJwt accepts a CA-signed token and returns its scoped claims', () => {
  const claims = verifyDevJwt(mint(), ca.publicKey, NOW);
  assert.equal(claims.sub, 'host-1');
  assert.equal(claims.stack, 'stack-1');
  assert.equal(claims.role, 'app');
});

test('verifyDevJwt rejects alg:none and HS256 so the token cannot pick its own verification scheme', () => {
  const [, body] = mint().split('.');
  assert.throws(() => verifyDevJwt(`${b64url({ alg: 'none' })}.${body}.`, ca.publicKey, NOW), /unsupported JWT alg/);
  assert.throws(() => verifyDevJwt(signed({ alg: 'HS256' }, validClaims), ca.publicKey, NOW), /unsupported JWT alg/);
});

test('verifyDevJwt rejects a token signed by a different CA', () => {
  assert.throws(
    () => verifyDevJwt(signed({ alg: 'RS256' }, validClaims, otherCa.privateKey), ca.publicKey, NOW),
    /bad JWT signature/,
  );
});

test('verifyDevJwt rejects an expired token', () => {
  assert.throws(() => verifyDevJwt(mint(60), ca.publicKey, NOW + 61), /JWT expired/);
});

test('verifyDevJwt rejects tokens missing an authoritative claim instead of treating them as unscoped', () => {
  for (const [claim, message] of [
    ['stack', /JWT missing stack/],
    ['sub', /JWT missing sub/],
    ['jti', /JWT missing jti/],
    ['exp', /JWT missing exp/],
  ] as const) {
    const claims: Record<string, unknown> = { ...validClaims };
    delete claims[claim];
    assert.throws(() => verifyDevJwt(signed({ alg: 'RS256' }, claims), ca.publicKey, NOW), message);
  }
  assert.throws(
    () => verifyDevJwt(signed({ alg: 'RS256' }, { ...validClaims, iss: 'someone-else' }), ca.publicKey, NOW),
    /unexpected JWT issuer/,
  );
});

test('verifyAndConsumeDevJwt spends the token so a captured copy cannot enroll again', () => {
  const guard = new ReplayGuard();
  const token = mint();
  verifyAndConsumeDevJwt(token, ca.publicKey, guard, NOW);
  assert.throws(() => verifyAndConsumeDevJwt(token, ca.publicKey, guard, NOW), /replay rejected/);
});

test('ReplayGuard forgets a jti only after the token itself has expired', () => {
  const guard = new ReplayGuard();
  guard.consume('j1', NOW + 10, NOW);
  assert.throws(() => guard.consume('j1', NOW + 10, NOW + 10), /replay rejected/);
  assert.doesNotThrow(() => guard.consume('j1', NOW + 100, NOW + 11));
});
