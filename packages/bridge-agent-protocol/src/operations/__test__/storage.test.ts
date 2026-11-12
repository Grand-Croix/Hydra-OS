import { describe, expect, it } from 'vitest';

import { ScratchDiskId, prepareScratch } from '../storage.js';

describe('storage.prepareScratch', () => {
  it('accepts an allowlist of serials and WWNs', () => {
    const input = prepareScratch.input.parse({
      allowlist: [
        { serial: 'S1', wwn: null },
        { serial: null, wwn: 'eui.0001' },
      ],
    });
    expect(input.allowlist).toHaveLength(2);
  });

  it('accepts an empty allowlist', () => {
    expect(prepareScratch.input.parse({ allowlist: [] }).allowlist).toEqual([]);
  });

  it('returns the chosen disk and whether it was reused', () => {
    const output = prepareScratch.output.parse({
      device: 'nvme1n1',
      serial: 'S1',
      wwn: null,
      size_bytes: 3_840_000_000_000,
      reused: false,
    });
    expect(output.device).toBe('nvme1n1');
  });

  it('rejects a negative disk size', () => {
    const output = prepareScratch.output.safeParse({
      device: 'nvme1n1',
      serial: 'S1',
      wwn: null,
      size_bytes: -1,
      reused: false,
    });
    expect(output.success).toBe(false);
  });
});

describe('ScratchDiskId', () => {
  it('accepts an entry with a serial, a WWN, or both', () => {
    for (const id of [
      { serial: 'S1', wwn: null },
      { serial: null, wwn: 'eui.1' },
      { serial: 'S1', wwn: 'eui.1' },
    ]) {
      expect(ScratchDiskId.safeParse(id).success).toBe(true);
    }
  });

  it('rejects an entry with neither a serial nor a WWN', () => {
    expect(ScratchDiskId.safeParse({ serial: null, wwn: null }).success).toBe(false);
  });
});
