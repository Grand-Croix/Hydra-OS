import { describe, expect, it } from 'vitest';

import { DevenvConfigModelSchema } from '../pc-schemas';

const entry = { path: 'fleet.autoStart', label: 'Auto-start fleet', group: 'Fleet', description: 'd', kind: 'bool' };

describe('knob catalog portability', () => {
  it('reads a knob without the field as portable', () => {
    const model = DevenvConfigModelSchema.parse({ catalog: [entry], values: [{ path: entry.path, value: true }] });
    expect(model.catalog[0]?.portable).toBe(true);
  });

  it('keeps a declared non-portable knob', () => {
    const model = DevenvConfigModelSchema.parse({
      catalog: [{ ...entry, portable: false }],
      values: [{ path: entry.path, value: true }],
    });
    expect(model.catalog[0]?.portable).toBe(false);
  });
});
