import { describe, expect, it } from 'vitest';
import {
  additionalRouteMetric,
  dedupeAdditionalRoutes,
  dedupeByGateway,
  ethernetMetric,
  northSouthBondMetric,
  vlanMetric,
  VPC_INBAND_FALLBACK_ROUTE,
} from '../vpc-planner';

describe('VPC metric rules', () => {
  it('north-south bond: 50 normally, 300 when deprovisioning', () => {
    expect(northSouthBondMetric(false)).toBe(50);
    expect(northSouthBondMetric(true)).toBe(300);
  });

  it('ethernet: three-way branch, and in-band while deprovisioning emits NO metric', () => {
    const at = (o: Partial<Parameters<typeof ethernetMetric>[0]>) =>
      ethernetMetric(
        { isNorthSouth: false, isInBand: false, isDeprovisioning: false, routingPriority: null, ...o },
        100,
      );

    // north-south arm
    expect(at({ isNorthSouth: true, isDeprovisioning: true })).toBe(300);
    // deprovisioning beats an explicit priority on north-south
    expect(at({ isNorthSouth: true, isDeprovisioning: true, routingPriority: 42 })).toBe(300);
    expect(at({ isNorthSouth: true })).toBeNull();
    expect(at({ isNorthSouth: true, routingPriority: 42 })).toBeNull();

    // in-band arm — the one that emits no metric line at all
    expect(at({ isInBand: true, isDeprovisioning: true })).toBeNull();
    expect(at({ isInBand: true, isDeprovisioning: true, routingPriority: 42 })).toBeNull();
    expect(at({ isInBand: true })).toBe(200);
    expect(at({ isInBand: true, routingPriority: 42 })).toBe(42);

    // plain arm — deprovisioning is irrelevant here
    expect(at({})).toBe(100);
    expect(at({ isDeprovisioning: true })).toBe(100);
    expect(at({ routingPriority: 42 })).toBe(42);

    // north-south wins when an interface is tagged both
    expect(at({ isNorthSouth: true, isInBand: true, isDeprovisioning: true })).toBe(300);
  });

  it('dedupes default routes by gateway and additional routes by to|via', () => {
    expect(
      dedupeByGateway([{ router: '10.0.0.1' }, { router: '10.0.0.1' }, { router: '10.0.0.2' }, { router: null }]),
    ).toEqual([{ router: '10.0.0.1' }, { router: '10.0.0.2' }]);

    expect(
      dedupeAdditionalRoutes([
        { to: '10.1.0.0/16', via: '10.0.0.9' },
        { to: '10.1.0.0/16', via: '10.0.0.9' },
        { to: '10.1.0.0/16', via: '10.0.0.8' },
      ]),
    ).toHaveLength(2);
  });

  it('the in-band fallback route targets 10.0.0.0/8, not a default route', () => {
    expect(VPC_INBAND_FALLBACK_ROUTE).toEqual({ to: '10.0.0.0/8', metric: 100 });
  });

  it('vlan: secondary offset is 50 on vpc servers, NOT the 500 used elsewhere', () => {
    expect(
      vlanMetric({ isNorthSouth: false, isDeprovisioning: false, routingPriority: null, role: 'primary' }, 100),
    ).toBe(100);
    expect(
      vlanMetric({ isNorthSouth: false, isDeprovisioning: false, routingPriority: null, role: 'secondary' }, 100),
    ).toBe(150);
    expect(
      vlanMetric({ isNorthSouth: true, isDeprovisioning: false, routingPriority: null, role: 'primary' }, 100),
    ).toBe(200);
    expect(
      vlanMetric({ isNorthSouth: true, isDeprovisioning: true, routingPriority: null, role: 'primary' }, 100),
    ).toBe(300);
    expect(
      vlanMetric({ isNorthSouth: false, isDeprovisioning: false, routingPriority: 42, role: 'secondary' }, 100),
    ).toBe(42);
  });

  it('additional routes gain 100 only on in-band interfaces', () => {
    expect(additionalRouteMetric(200, false)).toBe(200);
    expect(additionalRouteMetric(200, true)).toBe(300);
  });
});
