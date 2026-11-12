// Proves the hub provider and circuit type request schemas cap the name at 100 characters after
// trimming, so an oversized or blank name is a 400 instead of a stored row.
import { describe, expect, it } from 'vitest';
import {
  CIRCUIT_CATALOG_NAME_MESSAGE,
  CreateCircuitTypeRequestSchema,
  CreateProviderRequestSchema,
  UpdateCircuitTypeRequestSchema,
  UpdateProviderRequestSchema,
} from '../circuits';

const schemas = {
  'provider create': (name: unknown) => CreateProviderRequestSchema.safeParse({ name, slug: 'level-3' }),
  'provider update': (name: unknown) => UpdateProviderRequestSchema.safeParse({ name }),
  'circuit type create': (name: unknown) => CreateCircuitTypeRequestSchema.safeParse({ name, slug: 'transit' }),
  'circuit type update': (name: unknown) => UpdateCircuitTypeRequestSchema.safeParse({ name }),
};

describe.each(Object.entries(schemas))('hub %s name', (_label, parse) => {
  it('accepts a 100-character name', () => {
    expect(parse('p'.repeat(100)).success).toBe(true);
  });

  it('refuses a 101-character name with the length message', () => {
    const result = parse('p'.repeat(101));

    expect(result.success).toBe(false);
    expect(result.error?.issues.find((issue) => issue.path[0] === 'name')?.message).toBe(CIRCUIT_CATALOG_NAME_MESSAGE);
  });

  it('refuses the 5000-character name that used to be stored verbatim', () => {
    expect(parse('p'.repeat(5000)).success).toBe(false);
  });

  it('refuses a whitespace-only name', () => {
    expect(parse('   ').success).toBe(false);
  });

  it('trims the name before measuring and storing it', () => {
    const result = parse(`  ${'p'.repeat(100)}  `);

    expect(result.success).toBe(true);
    expect(result.data?.name).toBe('p'.repeat(100));
  });
});
