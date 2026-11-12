import { describe, expect, it } from 'vitest';
import {
  GeocodingResolvedAddressSchema,
  GeocodingResolveQuerySchema,
  GeocodingSuggestionsQuerySchema,
} from '../geocoding';

describe('geocoding schemas', () => {
  it('accepts a 36-character url-safe session token', () => {
    expect(GeocodingSuggestionsQuerySchema.safeParse({ query: '1 Main', sessionToken: 'a'.repeat(36) }).success).toBe(
      true,
    );
  });

  it('rejects a 37-character session token', () => {
    expect(GeocodingSuggestionsQuerySchema.safeParse({ query: '1 Main', sessionToken: 'a'.repeat(37) }).success).toBe(
      false,
    );
  });

  it('rejects a session token with a character that is not url-safe', () => {
    expect(GeocodingSuggestionsQuerySchema.safeParse({ query: '1 Main', sessionToken: 'a/b' }).success).toBe(false);
  });

  it('rejects an empty query', () => {
    expect(GeocodingSuggestionsQuerySchema.safeParse({ query: '', sessionToken: 'token' }).success).toBe(false);
  });

  it('rejects a suggestion id longer than 512 characters', () => {
    expect(GeocodingResolveQuerySchema.safeParse({ suggestionId: 'x'.repeat(513), sessionToken: 'token' }).success).toBe(
      false,
    );
  });

  it('strips unknown keys from a resolved address', () => {
    expect(GeocodingResolvedAddressSchema.parse({ city: 'Springfield', apiKey: 'settings-secret' })).toEqual({
      city: 'Springfield',
    });
  });
});
