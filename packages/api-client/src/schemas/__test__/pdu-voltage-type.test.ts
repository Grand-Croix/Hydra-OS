import { describe, expect, it } from 'vitest';
import { pduRoutes } from '../../contract/pdus';
import { PduVoltageTypeFormInputSchema, UpdatePduRequestSchema } from '../pdus';

describe('UpdatePduRequestSchema voltageType', () => {
  it.each(['', '   ', '\t\n'])('rejects %j, which would store a value that reads as unset', (voltageType) => {
    expect(UpdatePduRequestSchema.safeParse({ voltageType }).success).toBe(false);
  });

  it('trims a padded voltage so the stored value is the one the detail page shows', () => {
    expect(UpdatePduRequestSchema.parse({ voltageType: ' 208V ' }).voltageType).toBe('208V');
  });

  it('caps the voltage at 32 characters so prose cannot land in the column', () => {
    expect(UpdatePduRequestSchema.safeParse({ voltageType: 'v'.repeat(32) }).success).toBe(true);
    expect(UpdatePduRequestSchema.safeParse({ voltageType: 'v'.repeat(33) }).success).toBe(false);
  });

  it('accepts a voltage outside the documented examples, because they are examples not an enum', () => {
    expect(UpdatePduRequestSchema.parse({ voltageType: '230V' }).voltageType).toBe('230V');
  });

  it('accepts null to clear the voltage, and an omitted field to leave it alone', () => {
    expect(UpdatePduRequestSchema.parse({ voltageType: null }).voltageType).toBeNull();
    expect(UpdatePduRequestSchema.parse({}).voltageType).toBeUndefined();
  });
});

describe('PduVoltageTypeFormInputSchema', () => {
  it.each(['', '   '])('accepts %j and trims it to empty, so a blank form field submits as null', (input) => {
    expect(PduVoltageTypeFormInputSchema.parse(input)).toBe('');
  });

  it('trims a padded voltage the same way the request schema does', () => {
    expect(PduVoltageTypeFormInputSchema.parse(' 208V ')).toBe('208V');
  });

  it('blocks the same 33-character value the request schema rejects, so the form never submits a 400', () => {
    const tooLong = 'v'.repeat(33);
    expect(PduVoltageTypeFormInputSchema.safeParse(tooLong).success).toBe(false);
    expect(UpdatePduRequestSchema.safeParse({ voltageType: tooLong }).success).toBe(false);
    expect(PduVoltageTypeFormInputSchema.safeParse('v'.repeat(32)).success).toBe(true);
  });
});

describe('the PDU update route', () => {
  it('validates its body with the schema above, so the voltage rule is what the server enforces', () => {
    expect(pduRoutes.updatePdu.body).toBe(UpdatePduRequestSchema);
    expect(pduRoutes.updatePdu.responses).toHaveProperty('400');
  });
});
