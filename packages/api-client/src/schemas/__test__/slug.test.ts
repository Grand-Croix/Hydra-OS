// Proves the shared kebab-case slug rule, and that the manufacturer and region request
// schemas it backs still reject the same value with the same message.
import { describe, expect, it } from 'vitest';
import { CreateManufacturerRequestSchema } from '../manufacturers';
import { CreateRegionRequestSchema } from '../regions';
import { SLUG_MESSAGE, SLUG_PATTERN, SlugSchema, optionalSlugInputSchema } from '../slug';

describe('SlugSchema', () => {
  it.each(['dell', 'super-micro', 'chaos-zo5ztwwr-m1', 'h100'])('accepts the kebab-case slug %j', (slug) => {
    expect(SlugSchema.parse(slug)).toBe(slug);
  });

  it('trims before matching, so padding is not a format error', () => {
    expect(SlugSchema.parse('  super-micro  ')).toBe('super-micro');
  });

  it.each(['', '   ', 'Space Slash /Q# 1', 'Super_Micro', 'super--micro', '-dell', 'dell-', 'DELL', 'dell.com'])(
    'rejects %j with the shared message',
    (slug) => {
      const result = SlugSchema.safeParse(slug);

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
    },
  );
});

describe('every explicit slug field shares the rule', () => {
  const bad = 'Bad Slug /?? ## zo5';

  it('rejects the same value with the same message on manufacturer and region create', () => {
    const manufacturer = CreateManufacturerRequestSchema.safeParse({ name: 'Super Micro', slug: bad });
    const region = CreateRegionRequestSchema.safeParse({
      name: 'North America',
      slug: bad,
      centroidLat: 0,
      centroidLng: 0,
      boundary: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-125, 24],
              [-66, 24],
              [-66, 49],
              [-125, 49],
              [-125, 24],
            ],
          ],
        ],
      },
    });

    expect(manufacturer.success).toBe(false);
    expect(region.success).toBe(false);
    expect(manufacturer.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
    expect(region.error?.issues.find((i) => i.path[0] === 'slug')?.message).toBe(SLUG_MESSAGE);
  });

  it('exposes the pattern the form schemas reuse, with no sticky global flag', () => {
    expect(SLUG_PATTERN.global).toBe(false);
    expect(SLUG_PATTERN.test('super-micro')).toBe(true);
    expect(SLUG_PATTERN.test('super-micro')).toBe(true);
  });
});

describe('optionalSlugInputSchema', () => {
  it('accepts blank, because the fields it backs let the server derive the slug', () => {
    expect(optionalSlugInputSchema().parse('   ')).toBe('');
  });

  it('accepts a kebab-case slug, trimmed', () => {
    expect(optionalSlugInputSchema().parse('  dell-poweredge-r760  ')).toBe('dell-poweredge-r760');
  });

  it('holds a typed slug to the same rule, with the same message', () => {
    const result = optionalSlugInputSchema().safeParse('Bad Slug /?? ## zo5');

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(SLUG_MESSAGE);
  });

  it('grandfathers the stored slug an edit form resends unchanged', () => {
    expect(optionalSlugInputSchema('Chaos JUNK/Up').safeParse('Chaos JUNK/Up').success).toBe(true);
    expect(optionalSlugInputSchema('Chaos JUNK/Up').safeParse('Other JUNK/Up').success).toBe(false);
  });
});
