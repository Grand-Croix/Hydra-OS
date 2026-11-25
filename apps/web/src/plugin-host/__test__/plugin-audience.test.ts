// The audience rule table: which audience a manifest gets, and which viewer facts each audience lets in.
import { describe, expect, it } from 'vitest';

import { audienceAllows, effectiveAudience } from '../plugin-audience';

const NOBODY = { isOperatorAudience: false, isStaff: false };
const OPERATOR = { isOperatorAudience: true, isStaff: false };
const STAFF = { isOperatorAudience: true, isStaff: true };

describe('effectiveAudience', () => {
  it('defaults to tenant', () => {
    expect(effectiveAudience({})).toBe('tenant');
  });

  it('reads operatorOnly as the operator audience', () => {
    expect(effectiveAudience({ operatorOnly: true })).toBe('operator');
    expect(effectiveAudience({ operatorOnly: true, audience: 'tenant' })).toBe('operator');
  });

  it.each(['{"operatorOnly":1}', '{"operatorOnly":"true"}'])(
    'reads the truthy operatorOnly of the untyped manifest %s as the operator audience',
    (manifest) => {
      expect(effectiveAudience(JSON.parse(manifest))).toBe('operator');
    },
  );

  it('keeps a declared audience that is as strict as operatorOnly or stricter', () => {
    expect(effectiveAudience({ operatorOnly: true, audience: 'staff' })).toBe('staff');
    expect(effectiveAudience({ audience: 'operator' })).toBe('operator');
    expect(effectiveAudience({ operatorOnly: true, audience: 'operator' })).toBe('operator');
    expect(effectiveAudience({ operatorOnly: false, audience: 'staff' })).toBe('staff');
  });
});

describe('audienceAllows', () => {
  it('lets each viewer into the tenant audience', () => {
    expect([NOBODY, OPERATOR, STAFF].map((facts) => audienceAllows('tenant', facts))).toEqual([true, true, true]);
  });

  it('lets the operator audience into the operator audience', () => {
    expect([NOBODY, OPERATOR, STAFF].map((facts) => audienceAllows('operator', facts))).toEqual([false, true, true]);
  });

  it('lets only staff into the staff audience', () => {
    expect([NOBODY, OPERATOR, STAFF].map((facts) => audienceAllows('staff', facts))).toEqual([false, false, true]);
  });
});
