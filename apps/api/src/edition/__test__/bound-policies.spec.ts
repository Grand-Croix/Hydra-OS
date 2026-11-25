import { describe, expect, it } from 'vitest';

import { OPERATOR_POLICY, type OperatorPolicy } from '../../common/authz/operator-policy';
import { type HubStaffPolicy, STAFF_POLICY, type StaffCandidate } from '../../common/authz/staff-policy';
import { SUPPLY_TENANCY_POLICY, type SupplyTenancyPolicy } from '../../common/authz/supply-tenancy-policy';
import type { AllowedOrgTypesProvider } from '../../organizations/allowed-org-types.provider';
import { ALLOWED_ORG_TYPES } from '../../organizations/organizations.tokens';
import { ZONE_TELEMETRY_POLICY, type ZoneTelemetryPolicy } from '../../zones/zone-telemetry-policy';
import { composeEdition, STAND_IN_ID, StandInPolicyModule } from './policy-bindings.fixture';

function candidate(userId: string): StaffCandidate {
  return {
    userId,
    memberOrganizationIds: ['org-1'],
    authType: 'session',
    sessionProviderId: null,
    sessionCreatedAt: null,
    onStaffHost: false,
    staffKey: false,
  };
}

describe('edition policy delegates', () => {
  it('serve the core defaults when each policy contract falls back to its owner', async () => {
    const moduleRef = await composeEdition({ provider: null });

    expect(moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: true })).toBe(true);
    expect(moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: false })).toBe(false);
    expect(moduleRef.get<AllowedOrgTypesProvider>(ALLOWED_ORG_TYPES).getAllowedOrgTypes()).toEqual(['DemandCustomer']);
    expect(moduleRef.get<SupplyTenancyPolicy>(SUPPLY_TENANCY_POLICY).maxSupplyTenants()).toBe(1);
    expect(moduleRef.get<ZoneTelemetryPolicy>(ZONE_TELEMETRY_POLICY).hubTabEnabled()).toBe(true);
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isStaff(candidate('staff-user'))).toBe(false);
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).staffOrganizationId()).toBeNull();
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isBound()).toBe(false);
  });

  it('serve the bound implementations instead of the core defaults', async () => {
    const moduleRef = await composeEdition({ provider: STAND_IN_ID, modules: [StandInPolicyModule] });

    expect(moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: true })).toBe(false);
    expect(moduleRef.get<AllowedOrgTypesProvider>(ALLOWED_ORG_TYPES).getAllowedOrgTypes()).toEqual([
      'DemandCustomer',
      'SupplyCustomer',
    ]);
    expect(moduleRef.get<SupplyTenancyPolicy>(SUPPLY_TENANCY_POLICY).maxSupplyTenants()).toBe(Number.POSITIVE_INFINITY);
    expect(moduleRef.get<ZoneTelemetryPolicy>(ZONE_TELEMETRY_POLICY).hubTabEnabled()).toBe(false);
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isStaff(candidate('staff-user'))).toBe(true);
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isStaff(candidate('user-1'))).toBe(false);
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).staffOrganizationId()).toBe('staff-org');
    expect(moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isBound()).toBe(true);
  });

  it('throw instead of falling back when a bound implementation did not attach', async () => {
    const moduleRef = await composeEdition({ provider: STAND_IN_ID });

    expect(() =>
      moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: true }),
    ).toThrow('"hydraos/operator-policy/v1"');
    expect(() => moduleRef.get<AllowedOrgTypesProvider>(ALLOWED_ORG_TYPES).getAllowedOrgTypes()).toThrow(
      '"hydraos/org-type-policy/v1"',
    );
    expect(() => moduleRef.get<SupplyTenancyPolicy>(SUPPLY_TENANCY_POLICY).maxSupplyTenants()).toThrow(
      '"hydraos/supply-tenancy-policy/v1"',
    );
    expect(() => moduleRef.get<ZoneTelemetryPolicy>(ZONE_TELEMETRY_POLICY).hubTabEnabled()).toThrow(
      '"hydraos/zone-telemetry-policy/v1"',
    );
    expect(() => moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isStaff(candidate('staff-user'))).toThrow(
      '"hydraos/staff-policy/v1"',
    );
    expect(() => moduleRef.get<HubStaffPolicy>(STAFF_POLICY).isBound()).toThrow('"hydraos/staff-policy/v1"');
  });
});
