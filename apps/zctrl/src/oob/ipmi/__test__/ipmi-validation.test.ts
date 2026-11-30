import { describe, expect, it } from 'vitest';

import {
  IPMIValidationError,
  validateIp,
  validatePort,
  validateUsername,
} from '../validation.js';

describe('validateIp', () => {
  it('accepts canonical IPv4', () => {
    expect(validateIp('10.0.0.1')).toBe('10.0.0.1');
  });

  it('accepts canonical IPv6', () => {
    expect(validateIp('fd00::1')).toBe('fd00::1');
  });

  it('strips surrounding whitespace', () => {
    expect(validateIp('  10.0.0.1  ')).toBe('10.0.0.1');
  });

  it('rejects garbage input', () => {
    expect(() => validateIp('not-an-ip')).toThrow(IPMIValidationError);
  });
});

describe('validateUsername', () => {
  it('accepts a simple identifier', () => {
    expect(validateUsername('admin')).toBe('admin');
  });

  it('accepts braces, quotes and colons', () => {
    expect(validateUsername('{MACRO:"path":key}')).toBe('{MACRO:"path":key}');
  });

  it('rejects empty', () => {
    expect(() => validateUsername('')).toThrow(IPMIValidationError);
  });

  it('rejects too-long usernames', () => {
    expect(() => validateUsername('a'.repeat(200))).toThrow(IPMIValidationError);
  });

  it('rejects shell metacharacters', () => {
    expect(() => validateUsername('admin;rm')).toThrow(IPMIValidationError);
  });
});

describe('validatePort', () => {
  it('accepts an integer', () => {
    expect(validatePort(623)).toBe(623);
  });

  it('accepts a string integer', () => {
    expect(validatePort('623')).toBe(623);
  });

  it('rejects out-of-range', () => {
    expect(() => validatePort(70000)).toThrow(IPMIValidationError);
  });

  it('rejects zero', () => {
    expect(() => validatePort(0)).toThrow(IPMIValidationError);
  });

  it('rejects non-numeric strings', () => {
    expect(() => validatePort('not-a-number')).toThrow(IPMIValidationError);
  });
});

