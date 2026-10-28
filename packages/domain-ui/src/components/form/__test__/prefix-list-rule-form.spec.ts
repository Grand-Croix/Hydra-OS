import { describe, expect, it } from 'vitest';
import { prefixListRuleFormSchema, toPrefixListRuleBody } from '../prefix-list-rule-form';

const base = { sequence: 10, action: 'permit', prefix: '10.0.0.0/16' };

describe('prefixListRuleFormSchema', () => {
  it('anchors each violation to the field it concerns', () => {
    const schema = prefixListRuleFormSchema('ipv4');

    expect(schema.safeParse({ ...base, prefix: '', ge: 24, le: '' }).error?.issues[0]?.path).toEqual(['prefix']);
    expect(schema.safeParse({ ...base, ge: 40, le: '' }).error?.issues[0]?.path).toEqual(['ge']);
    expect(schema.safeParse({ ...base, ge: '', le: 8 }).error?.issues[0]?.path).toEqual(['le']);
    expect(schema.safeParse({ ...base, ge: 28, le: 24 }).error?.issues[0]?.path).toEqual(['le']);
    expect(schema.safeParse({ ...base, prefix: '2001:db8::/32', ge: '', le: '' }).error?.issues[0]?.path).toEqual([
      'prefix',
    ]);
  });

  it('accepts a bounded rule and maps blanks to null in the request body', () => {
    const parsed = prefixListRuleFormSchema('ipv4').parse({ ...base, ge: 24, le: 32 });

    expect(toPrefixListRuleBody({ ...parsed, ge: '', le: '' })).toEqual({
      sequence: 10,
      action: 'permit',
      prefix: '10.0.0.0/16',
      ge: null,
      le: null,
    });
  });
});
