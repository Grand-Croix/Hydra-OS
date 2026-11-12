import type { TenantType } from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import {
  DesignationOperatorPolicy,
  type OperatorCandidateOrg,
  type OperatorPolicy,
} from '../common/authz/operator-policy';
import { SingleSupplyTenancyPolicy, type SupplyTenancyPolicy } from '../common/authz/supply-tenancy-policy';
import {
  type AllowedOrgTypesProvider,
  DefaultAllowedOrgTypesProvider,
} from '../organizations/allowed-org-types.provider';
import { HOST_CONTRACT_REGISTRY, type HostContractRegistry } from '../plugin-host/host-contract-registry';
import { HubZoneTelemetryPolicy, type ZoneTelemetryPolicy } from '../zones/zone-telemetry-policy';

// no try/catch in these delegates: a bound policy with no attached instance must throw, because a fallback here seeds the default operator login

@Injectable()
export class BoundOperatorPolicy implements OperatorPolicy {
  private readonly fallback = new DesignationOperatorPolicy();

  constructor(@Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry) {}

  isInstanceOperator(org: OperatorCandidateOrg): boolean {
    return (this.contracts.get('hydraos/operator-policy/v1') ?? this.fallback).isInstanceOperator(org);
  }
}

@Injectable()
export class BoundOrgTypePolicy implements AllowedOrgTypesProvider {
  private readonly fallback = new DefaultAllowedOrgTypesProvider();

  constructor(@Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry) {}

  getAllowedOrgTypes(): TenantType[] {
    return (this.contracts.get('hydraos/org-type-policy/v1') ?? this.fallback).getAllowedOrgTypes();
  }
}

@Injectable()
export class BoundSupplyTenancyPolicy implements SupplyTenancyPolicy {
  private readonly fallback = new SingleSupplyTenancyPolicy();

  constructor(@Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry) {}

  maxSupplyTenants(): number {
    return (this.contracts.get('hydraos/supply-tenancy-policy/v1') ?? this.fallback).maxSupplyTenants();
  }
}

@Injectable()
export class BoundZoneTelemetryPolicy implements ZoneTelemetryPolicy {
  private readonly fallback = new HubZoneTelemetryPolicy();

  constructor(@Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry) {}

  hubTabEnabled(): boolean {
    return (this.contracts.get('hydraos/zone-telemetry-policy/v1') ?? this.fallback).hubTabEnabled();
  }
}
