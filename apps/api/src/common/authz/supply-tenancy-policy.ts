import type { SupplyTenancyPolicy } from '@hydrahost/plugin-sdk';

export type { SupplyTenancyPolicy };

export const SUPPLY_TENANCY_POLICY = 'SUPPLY_TENANCY_POLICY';

export class SingleSupplyTenancyPolicy implements SupplyTenancyPolicy {
  maxSupplyTenants(): number {
    return 1;
  }
}
