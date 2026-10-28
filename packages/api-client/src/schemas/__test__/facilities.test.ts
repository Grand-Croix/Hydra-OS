import { describe, expect, it } from 'vitest';
import {
  AttachColocationZoneRequestSchema,
  ColocationDetailSchema,
  ColocationSchema,
  ColocationZoneAttachConflictSchema,
  CreateFacilityRequestSchema,
  FacilityDetailSchema,
  FacilitySchema,
} from '../facilities';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

const facility = {
  id: A,
  name: 'PhoenixNAP',
  operator: null,
  website: 'https://phoenixnap.com',
  notes: null,
  colocationCount: 1,
  contactCount: 0,
  createdAt: '2026-09-23T00:00:00.000Z',
  updatedAt: '2026-09-23T00:00:00.000Z',
};

describe('FacilitySchema', () => {
  it('parses a list item and coerces dates', () => {
    expect(FacilitySchema.parse(facility).createdAt).toBeInstanceOf(Date);
  });

  it('never exposes the admin-only internal name', () => {
    expect('internalName' in FacilitySchema.shape).toBe(false);
    expect('internalName' in ColocationSchema.shape).toBe(false);
  });
});

describe('FacilityDetailSchema', () => {
  it('requires the contacts list with role labels', () => {
    const contact = {
      id: B,
      name: 'Jane Doe',
      title: null,
      email: 'jane@example.com',
      phone: null,
      roles: ['Support'],
    };

    expect(FacilityDetailSchema.safeParse({ ...facility, contacts: [contact] }).success).toBe(true);
    expect(FacilityDetailSchema.safeParse(facility).success).toBe(false);
  });
});

describe('ColocationDetailSchema', () => {
  it('requires the contacts list with role labels', () => {
    const contact = {
      id: B,
      name: 'Jane Doe',
      title: null,
      email: 'jane@example.com',
      phone: null,
      roles: ['Support'],
    };
    const colocation = {
      id: A,
      name: 'Suite 210',
      notes: null,
      facility: { id: B, name: 'PhoenixNAP' },
      zoneCount: 0,
      contactCount: 1,
      createdAt: '2026-09-23T00:00:00.000Z',
      updatedAt: '2026-09-23T00:00:00.000Z',
    };

    expect(ColocationDetailSchema.safeParse({ ...colocation, contacts: [contact] }).success).toBe(true);
    expect(ColocationDetailSchema.safeParse(colocation).success).toBe(false);
  });
});

describe('CreateFacilityRequestSchema', () => {
  it('rejects a malformed website', () => {
    expect(CreateFacilityRequestSchema.safeParse({ name: 'PhoenixNAP', website: 'not a url' }).success).toBe(false);
  });

  it('accepts only http and https website schemes', () => {
    const parse = (website: string) => CreateFacilityRequestSchema.safeParse({ name: 'PhoenixNAP', website }).success;

    expect(parse('https://phoenixnap.com')).toBe(true);
    expect(parse('http://phoenixnap.com')).toBe(true);
    expect(parse('javascript:alert(1)')).toBe(false);
    expect(parse('data:text/html,<script>alert(1)</script>')).toBe(false);
  });
});

describe('AttachColocationZoneRequestSchema', () => {
  it('requires a zone uuid', () => {
    expect(AttachColocationZoneRequestSchema.safeParse({ zoneId: 'zone-1' }).success).toBe(false);
    expect(AttachColocationZoneRequestSchema.safeParse({ zoneId: A, confirmMove: true }).success).toBe(true);
  });
});

describe('ColocationZoneAttachConflictSchema', () => {
  it('accepts a tombstoned facility as null', () => {
    const conflict = { message: 'Zone already attached', colocationId: A, colocationName: 'Suite 210', facility: null };

    expect(ColocationZoneAttachConflictSchema.safeParse(conflict).success).toBe(true);
  });
});
