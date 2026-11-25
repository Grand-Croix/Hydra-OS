import {
  type ContractDefinition,
  CORE_CONTRACTS,
  type CoreContractId,
  type InstanceOperatorPolicy,
  type OrgTypePolicy,
  provideContract,
  type ProvidedContract,
  type StaffCandidate,
  type StaffPolicy,
  type SupplyTenancyPolicy,
  type TenantType,
  type ZoneTelemetryPolicy,
} from '@hydrahost/plugin-sdk';
import type { ContractBindingRow, ContractBindingTable } from '@hydrahost/plugins-config';
import { Module, type ModuleMetadata, type Provider } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';

import { pluginContractWiring } from '../../plugin-host/contract-collector';
import { ContractRegistryModule } from '../../plugin-host/contract-registry.module';
import {
  contractDefinitionMap,
  HOST_CONTRACT_REGISTRY,
  HostContractRegistry,
} from '../../plugin-host/host-contract-registry';
import { EditionModule } from '../edition.module';

export const CORE_DEFINITIONS = contractDefinitionMap(Object.values<ContractDefinition>(CORE_CONTRACTS));

export const POLICY_CONTRACTS: readonly CoreContractId[] = [
  'hydraos/operator-policy/v1',
  'hydraos/org-type-policy/v1',
  'hydraos/supply-tenancy-policy/v1',
  'hydraos/zone-telemetry-policy/v1',
  'hydraos/staff-policy/v1',
];

const FALLBACKS: Readonly<Record<string, string>> = {
  'hydraos/operator-policy/v1': 'core-designation',
  'hydraos/org-type-policy/v1': 'core-demand-customer',
  'hydraos/supply-tenancy-policy/v1': 'core-single-supply',
  'hydraos/zone-telemetry-policy/v1': 'core-hub-telemetry',
  'hydraos/staff-policy/v1': 'core-no-staff',
};

export const STAND_IN_ID = 'stand-in-policies';

export function policyTable(
  provider: string | null,
  provides: readonly ProvidedContract[] = POLICY_CONTRACTS,
): ContractBindingTable {
  const rows = POLICY_CONTRACTS.map(
    (contract): ContractBindingRow =>
      provider === null || !provides.includes(contract)
        ? {
            contract,
            cardinality: 'one',
            runsOn: 'hub',
            provider: null,
            candidates: [],
            reason: 'owner-fallback',
            fallback: FALLBACKS[contract],
            definedBy: 'hydraos',
            slots: [],
          }
        : {
            contract,
            cardinality: 'one',
            runsOn: 'hub',
            provider,
            candidates: [provider],
            reason: 'bind',
            layer: 'test',
            definedBy: 'hydraos',
            slots: [],
          },
  );
  return { rows, problems: [], configFile: undefined };
}

export class DenyingOperatorPolicy implements InstanceOperatorPolicy {
  isInstanceOperator(): boolean {
    return false;
  }
}

export class SupplyOrgTypePolicy implements OrgTypePolicy {
  getAllowedOrgTypes(): TenantType[] {
    return ['DemandCustomer', 'SupplyCustomer'];
  }
}

export class UnlimitedSupplyTenancyPolicy implements SupplyTenancyPolicy {
  maxSupplyTenants(): number {
    return Number.POSITIVE_INFINITY;
  }
}

export class AdminZoneTelemetryPolicy implements ZoneTelemetryPolicy {
  hubTabEnabled(): boolean {
    return false;
  }
}

export class StandInStaffPolicy implements StaffPolicy {
  staffOrganizationId(): string {
    return 'staff-org';
  }

  isStaff(candidate: StaffCandidate): boolean {
    return candidate.userId === 'staff-user';
  }
}

@Module({
  providers: [
    DenyingOperatorPolicy,
    SupplyOrgTypePolicy,
    UnlimitedSupplyTenancyPolicy,
    AdminZoneTelemetryPolicy,
    StandInStaffPolicy,
    provideContract('hydraos/operator-policy/v1', DenyingOperatorPolicy),
    provideContract('hydraos/org-type-policy/v1', SupplyOrgTypePolicy),
    provideContract('hydraos/supply-tenancy-policy/v1', UnlimitedSupplyTenancyPolicy),
    provideContract('hydraos/zone-telemetry-policy/v1', AdminZoneTelemetryPolicy),
    provideContract('hydraos/staff-policy/v1', StandInStaffPolicy),
    pluginContractWiring(STAND_IN_ID, { provides: POLICY_CONTRACTS }, policyTable(STAND_IN_ID), CORE_DEFINITIONS).collector,
  ],
})
export class StandInPolicyModule {}

export async function composeEdition(options: {
  provider: string | null;
  provides?: readonly ProvidedContract[];
  modules?: ModuleMetadata['imports'];
  providers?: Provider[];
}): Promise<TestingModule> {
  return Test.createTestingModule({
    imports: [ContractRegistryModule, EditionModule, ...(options.modules ?? [])],
    providers: options.providers ?? [],
  })
    .overrideProvider(HOST_CONTRACT_REGISTRY)
    .useValue(new HostContractRegistry(policyTable(options.provider, options.provides), CORE_DEFINITIONS))
    .compile();
}
