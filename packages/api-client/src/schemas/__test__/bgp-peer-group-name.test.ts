import { describe, expect, it } from 'vitest';
import { CreateBgpPeerGroupRequestSchema, UpdateBgpPeerGroupRequestSchema } from '../bgp';

// A peer group is identified in every list and picker by its name alone, so a name that is
// blank once trimmed renders an unidentifiable row. Proves trim, non-empty, 1–100.
function createNameIssues(name: string): string[] {
  const result = CreateBgpPeerGroupRequestSchema.safeParse({ name });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('CreateBgpPeerGroupRequestSchema.name', () => {
  it('trims surrounding whitespace', () => {
    expect(CreateBgpPeerGroupRequestSchema.parse({ name: '  transit-upstream  ' }).name).toBe('transit-upstream');
  });

  it.each([
    ['empty', ''],
    ['whitespace only', '   '],
  ])('rejects an %s name as required', (_label, name) => {
    expect(createNameIssues(name)).toEqual(['Peer group name is required']);
  });

  it('accepts 100 characters', () => {
    expect(createNameIssues('n'.repeat(100))).toEqual([]);
  });

  it('accepts 100 characters with surrounding whitespace', () => {
    expect(createNameIssues(` ${'n'.repeat(100)} `)).toEqual([]);
  });

  it('rejects 101 characters with the limit in the message', () => {
    expect(createNameIssues('n'.repeat(101))).toEqual(['Peer group name must be at most 100 characters']);
  });
});

describe('UpdateBgpPeerGroupRequestSchema.name', () => {
  it('leaves the name optional', () => {
    expect(UpdateBgpPeerGroupRequestSchema.safeParse({}).success).toBe(true);
  });

  it('trims the name and rejects a whitespace-only one', () => {
    expect(UpdateBgpPeerGroupRequestSchema.parse({ name: ' transit-upstream ' }).name).toBe('transit-upstream');
    expect(UpdateBgpPeerGroupRequestSchema.safeParse({ name: '  ' }).success).toBe(false);
  });

  it('accepts 100 characters and rejects 101', () => {
    expect(UpdateBgpPeerGroupRequestSchema.safeParse({ name: 'n'.repeat(100) }).success).toBe(true);
    expect(UpdateBgpPeerGroupRequestSchema.safeParse({ name: 'n'.repeat(101) }).success).toBe(false);
  });
});
