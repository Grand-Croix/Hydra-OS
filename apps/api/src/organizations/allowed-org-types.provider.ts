import type { OrgTypePolicy } from '@hydrahost/plugin-sdk';
import { TenantType } from '@repo/database';

export type AllowedOrgTypesProvider = OrgTypePolicy;

export class DefaultAllowedOrgTypesProvider implements AllowedOrgTypesProvider {
  getAllowedOrgTypes(): TenantType[] {
    return [TenantType.DemandCustomer];
  }
}
