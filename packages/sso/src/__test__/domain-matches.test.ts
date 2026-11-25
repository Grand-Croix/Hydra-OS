import { describe, expect, it } from 'vitest';
import { domainMatches } from '../sso-gate';

const suffix = { domain: 'example.com', exactDomain: false };
const exact = { domain: 'example.com', exactDomain: true };

describe('domainMatches', () => {
  it('matches the provider domain itself in both modes', () => {
    expect(domainMatches('example.com', suffix)).toBe(true);
    expect(domainMatches('example.com', exact)).toBe(true);
  });

  it('matches a subdomain when exactDomain is false', () => {
    expect(domainMatches('eu.example.com', suffix)).toBe(true);
    expect(domainMatches('a.eu.example.com', suffix)).toBe(true);
  });

  it('does not match a subdomain when exactDomain is true', () => {
    expect(domainMatches('eu.example.com', exact)).toBe(false);
    expect(domainMatches('a.eu.example.com', exact)).toBe(false);
  });

  it('does not match a domain that only ends with the same text', () => {
    expect(domainMatches('notexample.com', suffix)).toBe(false);
    expect(domainMatches('notexample.com', exact)).toBe(false);
  });

  it('trims and lowercases both sides', () => {
    expect(domainMatches(' EU.Example.COM ', { domain: ' example.COM ', exactDomain: false })).toBe(true);
    expect(domainMatches(' Example.COM ', { domain: ' EXAMPLE.com ', exactDomain: true })).toBe(true);
    expect(domainMatches(' EU.Example.COM ', { domain: ' example.COM ', exactDomain: true })).toBe(false);
  });
});
