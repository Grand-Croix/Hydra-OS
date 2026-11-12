import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The SSO page must match the verification code it describes: record shape, limits, labels, and the error strings members see.
const docs = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(docs, path), 'utf8');

const PAGE = read('content/organizations/single-sign-on.mdx');
const VERIFICATION = read('../../packages/sso/src/domain-verification.ts');
const GUARD = read('../api/src/organizations/sso/sso-verify-domain.guard.ts');
const RESOLVER = read('../api/src/organizations/sso/sso-domain-txt-resolver.ts');
const GATE = read('../../packages/sso/src/sso-gate.ts');
const ACCOUNT_GATE = read('../../packages/sso/src/sso-account-gate.ts');
const CARD = read('../web/src/components/sso-settings-card.tsx');
const SERVICE = read('../api/src/organizations/sso/organization-sso.service.ts');
const REQUIRED_GATE = read('../../packages/sso/src/sso-required-gate.ts');

const constant = (source, name) => source.match(new RegExp(`${name} = ([^;]+);`))?.[1];

test('the TXT record name and value prefix match the code', () => {
  const label = constant(VERIFICATION, 'SSO_VERIFICATION_LABEL')?.replaceAll("'", '');
  const prefix = constant(VERIFICATION, 'VALUE_PREFIX')?.replaceAll("'", '');
  assert.equal(label, '_hydraos-sso');
  assert.equal(prefix, 'hydraos-sso-verification=');
  assert.ok(PAGE.includes(`\`${label}.<your-domain>\``));
  assert.ok(PAGE.includes(`\`${prefix}<token>\``));
});

test('the token is 32 random bytes, so the page calls it long and random', () => {
  assert.match(VERIFICATION, /randomBytes\(32\)/);
  assert.match(PAGE, /long random value/);
});

test('the verify limit on the page matches the guard', () => {
  assert.equal(constant(GUARD, 'export const SSO_VERIFY_DOMAIN_MAX_REQUESTS'), '6');
  assert.equal(constant(GUARD, 'export const SSO_VERIFY_DOMAIN_WINDOW_SECONDS'), '60');
  assert.match(PAGE, /up to six times per minute/);
  assert.match(PAGE, /six per minute per organization/);
});

test('verification is one DNS TXT lookup with no other request', () => {
  assert.match(RESOLVER, /resolveTxt\(name\)/);
  assert.doesNotMatch(RESOLVER, /fetch\(|https?\.request|net\.connect/);
  assert.match(PAGE, /single DNS query for the TXT record/);
});

test('the three verify results on the page are the three the service returns', () => {
  for (const status of ['verified', 'pending', 'failed']) {
    assert.match(SERVICE, new RegExp(`status: '${status}'`));
  }
  for (const label of ['Verified', 'Pending', 'Failed']) {
    assert.match(PAGE, new RegExp(`\\| ${label}\\s+\\|`));
  }
});

test('the badge labels on the page match the settings card', () => {
  assert.match(CARD, /label: 'Claimed by another organization'/);
  assert.match(PAGE, /\*\*Claimed by another organization\*\*/);
  assert.match(CARD, /Pending verification/);
  assert.match(CARD, /Verify domain/);
  assert.match(PAGE, /\*\*Verify domain\*\*/);
});

test('the callback URL on the page matches the card: one shared URL for every organization', () => {
  assert.match(CARD, /return `\$\{origin\}\$\{API_PREFIX\}\/auth\$\{SSO_CALLBACK_PATH\}`;/);
  assert.doesNotMatch(CARD, /sso\/callback\/\$\{/);
  assert.ok(PAGE.includes('https://<hub>/api/v1/auth/sso/callback'));
  assert.ok(SERVICE.includes('export function ssoProviderIdForOrganization'));
});

test('the error messages quoted on the page exist in the code', () => {
  assert.ok(GATE.includes('SSO domain has not been verified for this provider'));
  assert.ok(PAGE.includes('SSO domain has not been verified for this provider'));
  assert.ok(GATE.includes('SSO sign-in is disabled for this provider'));
  assert.ok(ACCOUNT_GATE.includes('Your account is not eligible for SSO sign-up'));
  assert.ok(ACCOUNT_GATE.includes('could not be linked automatically'));
  assert.ok(SERVICE.includes('Could not discover the OIDC configuration'));
  assert.ok(REQUIRED_GATE.includes('Your organization requires SSO sign-in'));
});

test('account linking requires a verified provider and a matching email domain, the rules the page lists', () => {
  assert.match(
    ACCOUNT_GATE,
    /!provider\.domainVerifiedAt \|\| !emailDomain \|\| !domainMatches\(emailDomain, provider\.domain\)/,
  );
  assert.match(PAGE, /The provider's domain is verified\./);
  assert.match(PAGE, /email address asserted by the IdP is on the provider's domain or one of its subdomains/);
});

test('the page says only verified providers are offered, and the service reads only verified rows', () => {
  assert.match(SERVICE, /findAllVerified\(\)/);
  assert.match(PAGE, /never offered on the login page/);
});

test('changing the domain resets verification, as the page says', () => {
  assert.match(SERVICE, /domainVerifiedAt: null/);
  assert.match(PAGE, /verification resets, SSO turns off, and linked SSO accounts are unlinked/);
});

test('the legacy no-verification statement is gone from the operator doc', () => {
  assert.doesNotMatch(read('../../docs/sso.md'), /no DNS-based domain verification/i);
});

test('the page sits in the organizations section', () => {
  assert.match(PAGE, /^section: organizations$/m);
  assert.match(PAGE, /^slug: organizations\/single-sign-on$/m);
});
