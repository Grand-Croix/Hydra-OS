import { describe, expect, it } from 'vitest';
import {
  API_KEY_MAX_EXPIRES_IN_MILLISECONDS,
  API_KEY_MIN_EXPIRES_IN_MILLISECONDS,
  CreateApiKeyRequestSchema,
} from '../api-keys';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

describe('CreateApiKeyRequestSchema.expiresIn', () => {
  const base = { name: 'ci-key' };

  it('pins the limits to one and 365 days', () => {
    expect(API_KEY_MIN_EXPIRES_IN_MILLISECONDS).toBe(DAY_MILLISECONDS);
    expect(API_KEY_MAX_EXPIRES_IN_MILLISECONDS).toBe(365 * DAY_MILLISECONDS);
  });

  it('accepts the exact minimum of one day', () => {
    expect(
      CreateApiKeyRequestSchema.safeParse({ ...base, expiresIn: API_KEY_MIN_EXPIRES_IN_MILLISECONDS }).success,
    ).toBe(true);
  });

  it('accepts an omitted expiresIn (non-expiring key)', () => {
    expect(CreateApiKeyRequestSchema.safeParse(base).success).toBe(true);
  });

  it('accepts the exact maximum of 365 days', () => {
    expect(
      CreateApiKeyRequestSchema.safeParse({ ...base, expiresIn: API_KEY_MAX_EXPIRES_IN_MILLISECONDS }).success,
    ).toBe(true);
  });

  it.each([
    ['negative', -1],
    ['zero', 0],
    ['non-integer', API_KEY_MIN_EXPIRES_IN_MILLISECONDS + 0.5],
    ['below one day', API_KEY_MIN_EXPIRES_IN_MILLISECONDS - 1],
    ['above 365 days', API_KEY_MAX_EXPIRES_IN_MILLISECONDS + 1],
    ['ten years', 10 * 365 * DAY_MILLISECONDS],
  ])('rejects %s', (_label, value) => {
    expect(CreateApiKeyRequestSchema.safeParse({ ...base, expiresIn: value }).success).toBe(false);
  });

  it('states the allowed range when it rejects a duration', () => {
    const result = CreateApiKeyRequestSchema.safeParse({ ...base, expiresIn: 400 * DAY_MILLISECONDS });
    expect(result.error?.issues.map((issue) => issue.message)).toEqual(['Expiration must be between 1 and 365 days']);
  });
});

describe('CreateApiKeyRequestSchema.name', () => {
  it('accepts 32 characters', () => {
    expect(CreateApiKeyRequestSchema.safeParse({ name: 'a'.repeat(32) }).success).toBe(true);
  });

  it('rejects 33 characters', () => {
    expect(CreateApiKeyRequestSchema.safeParse({ name: 'a'.repeat(33) }).success).toBe(false);
  });
});
