// Proves the hub provider and circuit type create schemas enforce the shared kebab-case slug rule,
// that their update schemas stay loose so legacy rows remain editable, and the form-input variant.
import { describe, expect, it } from 'vitest';
import {
  CreateCircuitTypeRequestSchema,
  CreateProviderRequestSchema,
  UpdateCircuitTypeRequestSchema,
  UpdateProviderRequestSchema,
} from '../circuits';
import { RequiredSlugInputSchema, SLUG_MESSAGE, slugInputSchema } from '../slug';

const BAD_SLUGS = ['../../etc/<>!!', 'Foo', 'a--b', '-a', 'Chaos JUNK/Up', 'Up/PER Spaces'];

const createSchemas = {
  provider: (slug: unknown) => CreateProviderRequestSchema.safeParse({ name: 'Level 3', slug }),
  circuitType: (slug: unknown) => CreateCircuitTypeRequestSchema.safeParse({ name: 'Transit', slug }),
};

describe.each(Object.entries(createSchemas))('%s create', (_name, parse) => {
  it.each(BAD_SLUGS)('refuses the non-URL-safe slug %j, which keys the resource URL', (slug) => {
    const result = parse(slug);

    expect(result.success).toBe(false);
    expect(result.error?.issues.find((issue) => issue.path[0] === 'slug')?.message).toBe(SLUG_MESSAGE);
  });

  it('accepts a kebab-case slug and trims the padding around it', () => {
    expect(parse('level-3').success).toBe(true);
    expect(parse('  level-3  ').data?.slug).toBe('level-3');
  });

  it('still refuses a blank slug, so the field cannot be skipped', () => {
    expect(parse('').success).toBe(false);
    expect(parse(undefined).success).toBe(false);
  });
});

describe('update stays loose so rows slugged before the rule remain editable', () => {
  it.each(BAD_SLUGS)('lets the legacy slug %j back through on provider and circuit type update', (slug) => {
    expect(UpdateProviderRequestSchema.safeParse({ slug }).success).toBe(true);
    expect(UpdateCircuitTypeRequestSchema.safeParse({ slug }).success).toBe(true);
  });

  it.each(['', '   '])('still refuses the blank slug %j on update, so padding cannot smuggle one past', (slug) => {
    expect(UpdateProviderRequestSchema.safeParse({ slug }).success).toBe(false);
    expect(UpdateCircuitTypeRequestSchema.safeParse({ slug }).success).toBe(false);
  });

  it('trims the slug like create does, so padding never reads as a different value', () => {
    expect(UpdateProviderRequestSchema.parse({ slug: '  level-3  ' })).toEqual({ slug: 'level-3' });
    expect(UpdateCircuitTypeRequestSchema.parse({ slug: '  level-3  ' })).toEqual({ slug: 'level-3' });
  });
});

describe('slugInputSchema', () => {
  it.each(BAD_SLUGS)('refuses %j when there is no stored slug to match', (slug) => {
    const result = RequiredSlugInputSchema.safeParse(slug);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
  });

  it('accepts the unchanged stored slug an edit form resends, and nothing else invalid', () => {
    const schema = slugInputSchema('Chaos JUNK/Up');

    expect(schema.safeParse('Chaos JUNK/Up').success).toBe(true);
    expect(schema.safeParse('level-3').success).toBe(true);
    expect(schema.safeParse('Up/PER Spaces').success).toBe(false);
  });

  it('reports a blank slug as missing rather than malformed', () => {
    const result = RequiredSlugInputSchema.safeParse('   ');

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toEqual(['Slug is required']);
  });
});
