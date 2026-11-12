// Proves the VRF route distinguisher only accepts the three RFC 4364 forms, on every VRF write schema.
import { describe, expect, it } from 'vitest';
import {
  CreateVrfRequestSchema,
  OptionalRouteDistinguisherInputSchema,
  ROUTE_DISTINGUISHER_MESSAGE,
  routeDistinguisherInputSchema,
  RouteDistinguisherSchema,
  UpdateVrfRequestSchema,
} from '../ipam';

const VALID = [
  '0:0',
  '65000:1',
  '65535:4294967295',
  '65536:65535',
  '4294967295:0',
  '4294967295:65535',
  '0.0.0.0:0',
  '192.0.2.1:1',
  '255.255.255.255:65535',
];

const INVALID = [
  '',
  'zzz:1',
  'abc:1',
  'not-a-real-rd',
  'garbage',
  '65000',
  ':1',
  '65000:',
  '-1:1',
  '1.5:2.5',
  '65536:4294967295',
  '65535:4294967296',
  '4294967296:1',
  '4294967295:65536',
  '999999999999:1',
  '192.0.2.1:65536',
  '256.0.0.1:1',
  '192.0.2:1',
  '192.0.2.01:1',
  '9z9z:##',
  '065000:1',
  '65000:0001',
  '1:2:3',
];

describe('RouteDistinguisherSchema', () => {
  it.each(VALID)('accepts %s', (rd) => {
    expect(RouteDistinguisherSchema.safeParse(rd).success).toBe(true);
  });

  it.each(INVALID)('rejects %j with the route distinguisher message', (rd) => {
    const result = RouteDistinguisherSchema.safeParse(rd);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(ROUTE_DISTINGUISHER_MESSAGE);
  });

  it('trims surrounding whitespace before validating', () => {
    expect(RouteDistinguisherSchema.parse(' 65000:1 ')).toBe('65000:1');
  });
});

describe('VRF request schemas', () => {
  it.each(VALID)('accept rd %s', (rd) => {
    expect(CreateVrfRequestSchema.safeParse({ name: 'blue', rd }).success).toBe(true);
    expect(UpdateVrfRequestSchema.safeParse({ rd }).success).toBe(true);
  });

  it.each(INVALID)('reject rd %j', (rd) => {
    expect(CreateVrfRequestSchema.safeParse({ name: 'blue', rd }).success).toBe(false);
    expect(UpdateVrfRequestSchema.safeParse({ rd }).success).toBe(false);
  });

  it('still lets rd be omitted on create and cleared with null on update', () => {
    expect(CreateVrfRequestSchema.safeParse({ name: 'blue' }).success).toBe(true);
    expect(UpdateVrfRequestSchema.safeParse({ rd: null }).success).toBe(true);
  });
});

describe('OptionalRouteDistinguisherInputSchema', () => {
  it.each(['', '   ', ...VALID])('accepts form input %j', (rd) => {
    expect(OptionalRouteDistinguisherInputSchema.safeParse(rd).success).toBe(true);
  });

  it.each(INVALID.filter((rd) => rd !== ''))('rejects form input %j', (rd) => {
    const result = OptionalRouteDistinguisherInputSchema.safeParse(rd);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(ROUTE_DISTINGUISHER_MESSAGE);
  });
});

describe('routeDistinguisherInputSchema with a stored value', () => {
  const legacy = routeDistinguisherInputSchema('not-a-real-rd');

  it('lets an edit form resubmit a stored rd that predates validation', () => {
    expect(legacy.safeParse('not-a-real-rd').success).toBe(true);
  });

  it('still rejects any other invalid rd', () => {
    const result = legacy.safeParse('zzz:1');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(ROUTE_DISTINGUISHER_MESSAGE);
  });

  it('still accepts blank and valid rds', () => {
    expect(legacy.safeParse('').success).toBe(true);
    expect(legacy.safeParse('65000:1').success).toBe(true);
  });
});
