import { describe, expect, it } from 'vitest';
import { crossOrganizationRefusal, deleteImpactLabel, describeDeleteImpact } from '../delete-impact';

describe('describeDeleteImpact', () => {
  it('joins the counted kinds with commas and a final and, skipping empty ones', () => {
    expect(
      describeDeleteImpact([
        { recordType: 'prefix', count: 1 },
        { recordType: 'vlan', count: 0 },
        { recordType: 'ip-address', count: 41 },
        { recordType: 'ip-range', count: 1 },
      ]),
    ).toBe('1 prefix, 41 IP addresses and 1 IP range');
  });

  it('names a single kind on its own', () => {
    expect(describeDeleteImpact([{ recordType: 'cable', count: 1 }])).toBe('1 cable');
  });

  it('is null when nothing is counted', () => {
    expect(describeDeleteImpact([{ recordType: 'gateway', count: 0 }])).toBeNull();
  });
});

describe('deleteImpactLabel', () => {
  it('pluralizes by count', () => {
    expect(deleteImpactLabel({ recordType: 'front-port', count: 2 })).toBe('2 front ports');
    expect(deleteImpactLabel({ recordType: 'gateway', count: 1 })).toBe('1 gateway');
  });
});

describe('crossOrganizationRefusal', () => {
  it('names what another organization owns', () => {
    expect(crossOrganizationRefusal('This port', [{ recordType: 'cable', count: 1 }])).toBe(
      'This port is tied to 1 cable another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.',
    );
  });

  it('is null when nothing belongs to another organization', () => {
    expect(crossOrganizationRefusal('This VRF', [{ recordType: 'prefix', count: 0 }])).toBeNull();
  });
});
