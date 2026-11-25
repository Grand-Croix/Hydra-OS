// Proves: an auth request path passes only in the exact form that the auth library routes on.
import { describe, expect, it } from 'vitest';

import { isCanonicalAuthRequestPath, libraryRoutesOnRequestPath } from '../auth-request-path';

const AUTH = '/api/v1/auth';

const ROUTES = [
  'sso/providers',
  'sso/register',
  'sso/delete-provider',
  'organization/list',
  'api-key/list',
  'sign-in/email',
  'request-password-reset',
];

const PREFIX_FORMS: Record<string, (route: string) => string> = {
  'a parent segment before the route': (route) => `${AUTH}/x/../${route}`,
  'an encoded parent segment': (route) => `${AUTH}/x/%2e%2e/${route}`,
  'an upper-case encoded parent segment': (route) => `${AUTH}/x/%2E%2E/${route}`,
  'a half-encoded parent segment (dot first)': (route) => `${AUTH}/x/.%2e/${route}`,
  'a half-encoded parent segment (dot last)': (route) => `${AUTH}/x/%2e./${route}`,
  'a current segment before the route': (route) => `${AUTH}/./${route}`,
  'an encoded current segment': (route) => `${AUTH}/%2e/${route}`,
  'a backslash as the separator': (route) => `${AUTH}\\${route}`,
  'backslash parent segments': (route) => `${AUTH}/x\\..\\${route}`,
  'a double slash': (route) => `${AUTH}//${route}`,
  'a trailing parent segment': (route) => `${AUTH}/${route}/x/..`,
  'a trailing current segment': (route) => `${AUTH}/${route}/.`,
  'a tab inside the path': (route) => `${AUTH}/${route.slice(0, 2)}\t${route.slice(2)}`,
  'a fragment': (route) => `${AUTH}/${route}#x`,
  'a character that the parser encodes': (route) => `${AUTH}/${route}/{x}`,
  'no leading slash': (route) => `${AUTH.slice(1)}/${route}`,
  'an absolute-form target': (route) => `http://other.example${AUTH}/${route}`,
};

const INNER_FORMS: Record<string, string> = {
  'a parent segment inside the route': '/x/../',
  'an encoded parent segment inside the route': '/x/%2e%2e/',
  'a current segment inside the route': '/./',
  'an encoded current segment inside the route': '/%2e/',
  'a backslash inside the route': '\\',
  'backslash parent segments inside the route': '/x\\..\\',
  'a double slash inside the route': '//',
  'an encoded slash inside the route': '%2f',
  'an upper-case encoded slash inside the route': '%2F',
  'an encoded backslash inside the route': '%5c',
  'an upper-case encoded backslash inside the route': '%5C',
};

describe.each(ROUTES)('isCanonicalAuthRequestPath for %s', (route) => {
  it('passes the plain path', () => {
    expect(isCanonicalAuthRequestPath(`${AUTH}/${route}`)).toBe(true);
  });

  it.each(Object.entries(PREFIX_FORMS))('refuses %s', (_name, form) => {
    expect(isCanonicalAuthRequestPath(form(route))).toBe(false);
  });

  it.each(Object.entries(INNER_FORMS).filter(() => route.includes('/')))('refuses %s', (_name, separator) => {
    expect(isCanonicalAuthRequestPath(`${AUTH}/${route.replace('/', separator)}`)).toBe(false);
  });

  it('refuses a non-canonical path whatever the query string', () => {
    expect(isCanonicalAuthRequestPath(`${AUTH}/x/../${route}?a=1`)).toBe(false);
  });
});

describe('isCanonicalAuthRequestPath for paths in normal form', () => {
  it.each([
    `${AUTH}/sign-in/email?callbackURL=https%3A%2F%2Fa.b%2F..%2Fc`,
    `${AUTH}/sign-in/sso?callbackURL=/a/../b&x=%2e%2e&y=%5c`,
    `${AUTH}/sign-in/sso?next=//other.example/./x\\y`,
    `${AUTH}/get-session?`,
    `${AUTH}/sso/callback?code=a.b..c&state=x%2Fy`,
    `${AUTH}/sso/callback/org-cm5x9k2abc0001?code=abc&state=xyz`,
    `${AUTH}/sso/callback/acme.example`,
    `${AUTH}/sso/callback/..acme`,
    `${AUTH}/sso/callback/a%20b%40c`,
    `${AUTH}/sso/saml2/callback/org-1`,
    `${AUTH}/sso/saml2/sp/acs/org-1`,
    `${AUTH}/sso/saml2/sp/metadata?providerId=org-1&format=xml`,
    `${AUTH}/sign-in/email/`,
    `${AUTH}/SSO/providers`,
    `${AUTH}/sso/register;x=1`,
    `${AUTH}/sso/%72egister`,
  ])('passes %s', (rawUrl) => {
    expect(isCanonicalAuthRequestPath(rawUrl)).toBe(true);
  });
});

describe('libraryRoutesOnRequestPath', () => {
  it.each([
    ['http://localhost:3000/api/v1/auth/get-session', '/api/v1/auth/get-session'],
    ['https://hub.example/api/v1/auth/sso/callback/org-1?code=a', '/api/v1/auth/sso/callback/org-1?code=a'],
    ['https://hub.example/api/v1/auth/sign-in/email?x=/api/v1/auth/sso/register', '/api/v1/auth/sign-in/email'],
  ])('passes %s for the request %s', (libraryUrl, rawUrl) => {
    expect(libraryRoutesOnRequestPath(libraryUrl, rawUrl)).toBe(true);
  });

  it.each([
    ['http://localhost/api/v1/auth/sso/providers?x=/api/v1/auth/get-session', '/api/v1/auth/get-session'],
    ['http://localhost/api/v1/auth/sso/providers', '/api/v1/auth/sso/x/../providers'],
    ['http://localhost/api/v1/auth/request-password-reset?x=/api/v1/auth/sign-in/email', '/api/v1/auth/sign-in/email'],
    ['http://localhost//other.example/api/v1/auth/get-session', 'http://other.example/api/v1/auth/get-session'],
    ['not a url', '/api/v1/auth/get-session'],
  ])('refuses %s for the request %s', (libraryUrl, rawUrl) => {
    expect(libraryRoutesOnRequestPath(libraryUrl, rawUrl)).toBe(false);
  });
});
