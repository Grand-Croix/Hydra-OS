// Proves: STAFF_BASE_URL resolves to a checked staff hostname, and only the exact Host value matches it.
// Setup: pure functions over an env object and a Host header value.
import { describe, expect, it } from 'vitest';

import { InvalidStaffBaseUrlError, isStaffHostRequest, resolveStaffHost, type StaffHost } from '../staff-host';

const BASE_URL = 'https://app.example.com';

const staff: StaffHost = {
  origin: 'https://staff.example.com',
  host: 'staff.example.com',
  protocol: 'https',
  customerBaseUrl: BASE_URL,
};

function resolveWith(staffBaseUrl: string, env: Record<string, string> = { BASE_URL }) {
  return () => resolveStaffHost({ ...env, STAFF_BASE_URL: staffBaseUrl });
}

describe('resolveStaffHost', () => {
  it('returns null when STAFF_BASE_URL is unset or blank', () => {
    expect(resolveStaffHost({})).toBeNull();
    expect(resolveStaffHost({ STAFF_BASE_URL: '  ', BASE_URL })).toBeNull();
  });

  it('returns the origin, the host, the protocol and the customer base URL', () => {
    expect(resolveStaffHost({ STAFF_BASE_URL: 'https://Staff.Example.com/', BASE_URL })).toEqual(staff);
  });

  it('keeps a port that is not the default', () => {
    const resolved = resolveStaffHost({
      STAFF_BASE_URL: 'http://staff.localhost:5173',
      BASE_URL: 'http://localhost:3000',
      WEB_BASE_URL: 'http://localhost:5173',
    });

    expect(resolved).toMatchObject({
      origin: 'http://staff.localhost:5173',
      host: 'staff.localhost:5173',
      protocol: 'http',
    });
  });

  it('refuses a value that is not an http or https URL', () => {
    expect(resolveWith('staff.example.com')).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith('ftp://staff.example.com')).toThrow(InvalidStaffBaseUrlError);
  });

  it.each([
    'https://staff.example.com/admin',
    'https://staff.example.com/?x=1',
    'https://staff.example.com/#x',
    'https://u:p@staff.example.com',
  ])('refuses a path, a query, a fragment and credentials: %s', (value) => {
    expect(resolveWith(value)).toThrow(InvalidStaffBaseUrlError);
  });

  it.each([
    'https://*.example.com',
    'https://staff-*.example.com',
    'https://staff.example.com.',
    'https://staff..example.com',
    'https://staff_1.example.com',
    'https://staff,app.example.com',
    'https://-staff.example.com',
  ])('refuses a host that is not one DNS hostname or one IP literal: %s', (value) => {
    expect(resolveWith(value)).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith(value)).toThrow(/STAFF_BASE_URL.*DNS hostname.*IP literal/);
  });

  it.each([
    ['http://[::1]:3000', '[::1]:3000'],
    ['http://127.0.0.2:3000', '127.0.0.2:3000'],
    ['http://staff.localhost:3000', 'staff.localhost:3000'],
    ['http://xn--stff-moa.example.com', 'xn--stff-moa.example.com'],
  ])('accepts an IP literal and a DNS hostname: %s', (value, host) => {
    expect(resolveStaffHost({ STAFF_BASE_URL: value, BASE_URL: 'http://localhost:3000' })?.host).toBe(host);
  });

  it('refuses a staff hostname with no BASE_URL', () => {
    expect(resolveWith('https://staff.example.com', {})).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith('https://staff.example.com', {})).toThrow(/STAFF_BASE_URL.*BASE_URL/);
  });

  it('refuses the host of BASE_URL and the host of WEB_BASE_URL', () => {
    expect(resolveWith('https://app.example.com')).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith('https://app.example.com')).toThrow(/STAFF_BASE_URL.*BASE_URL/);

    const withWeb = { BASE_URL, WEB_BASE_URL: 'https://web.example.com' };
    expect(resolveWith('https://web.example.com', withWeb)).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith('https://web.example.com', withWeb)).toThrow(/STAFF_BASE_URL.*WEB_BASE_URL/);
  });

  it('refuses the hostname of BASE_URL and of WEB_BASE_URL on another port', () => {
    expect(resolveWith('https://app.example.com:8443')).toThrow(/STAFF_BASE_URL.*hostname.*BASE_URL/);

    const withWeb = { BASE_URL, WEB_BASE_URL: 'https://web.example.com' };
    expect(resolveWith('https://web.example.com:8443', withWeb)).toThrow(/STAFF_BASE_URL.*hostname.*WEB_BASE_URL/);
  });

  it('accepts another hostname on the port of BASE_URL and of WEB_BASE_URL', () => {
    const onBasePort = resolveStaffHost({ STAFF_BASE_URL: 'http://staff.localhost:3000', BASE_URL: 'http://localhost:3000' });
    const onWebPort = resolveStaffHost({
      STAFF_BASE_URL: 'http://staff.localhost:5173',
      BASE_URL: 'http://localhost:3000',
      WEB_BASE_URL: 'http://localhost:5173',
    });

    expect(onBasePort?.host).toBe('staff.localhost:3000');
    expect(onWebPort?.host).toBe('staff.localhost:5173');
  });

  it('refuses a scheme that differs from BASE_URL', () => {
    expect(resolveWith('http://staff.example.com')).toThrow(InvalidStaffBaseUrlError);
    expect(resolveWith('http://staff.example.com')).toThrow(/STAFF_BASE_URL.*BASE_URL/);
  });
});

describe('isStaffHostRequest', () => {
  it('matches the host in any case', () => {
    expect(isStaffHostRequest('STAFF.Example.com', staff)).toBe(true);
  });

  it('matches the host with the default port of the scheme', () => {
    expect(isStaffHostRequest('staff.example.com:443', staff)).toBe(true);
    expect(isStaffHostRequest('staff.example.com:8443', staff)).toBe(false);
    expect(isStaffHostRequest('staff.example.com:80', staff)).toBe(false);
  });

  it.each([
    'x@staff.example.com',
    'staff.example.com/x',
    'staff.example.com.',
    'staff.example.com.evil.test',
    'evilstaff.example.com',
    'staff.example.com, app.example.com',
    '',
    undefined,
  ])('does not match a value that is not exactly the host: %s', (value) => {
    expect(isStaffHostRequest(value, staff)).toBe(false);
  });

  it('is false for each value when no staff hostname is set', () => {
    expect(isStaffHostRequest('staff.example.com', null)).toBe(false);
  });
});
