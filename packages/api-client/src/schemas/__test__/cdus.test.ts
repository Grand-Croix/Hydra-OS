import { describe, expect, it } from 'vitest';
import { cduRoutes } from '../../contract/cdus';
import { UpdateCduRequestSchema } from '../cdus';

describe('UpdateCduRequestSchema coolantType', () => {
  it('trims a padded coolant type so the stored value is the visible one', () => {
    expect(UpdateCduRequestSchema.parse({ coolantType: ' water ' }).coolantType).toBe('water');
  });

  it('accepts null to clear the coolant type, and an omitted field to leave it alone', () => {
    expect(UpdateCduRequestSchema.parse({ coolantType: null }).coolantType).toBeNull();
    expect(UpdateCduRequestSchema.parse({}).coolantType).toBeUndefined();
  });

  it.each(['', '   ', '\t\n'])('rejects %j, which would store a value that reads as unset', (coolantType) => {
    expect(UpdateCduRequestSchema.safeParse({ coolantType }).success).toBe(false);
  });
});

describe('the CDU update route', () => {
  it('validates its body with the schema above, so the blank rule is what the server enforces', () => {
    expect(cduRoutes.updateCdu.body).toBe(UpdateCduRequestSchema);
    expect(cduRoutes.updateCdu.responses).toHaveProperty('400');
  });
});
