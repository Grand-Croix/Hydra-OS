import { Global, Module } from '@nestjs/common';

import { OPERATOR_POLICY } from '../common/authz/operator-policy';
import { SUPPLY_TENANCY_POLICY } from '../common/authz/supply-tenancy-policy';
import { ALLOWED_ORG_TYPES } from '../organizations/organizations.tokens';
import { ZONE_TELEMETRY_POLICY } from '../zones/zone-telemetry-policy';
import {
  BoundOperatorPolicy,
  BoundOrgTypePolicy,
  BoundSupplyTenancyPolicy,
  BoundZoneTelemetryPolicy,
} from './bound-policies';

@Global()
@Module({
  providers: [
    { provide: ALLOWED_ORG_TYPES, useClass: BoundOrgTypePolicy },
    { provide: OPERATOR_POLICY, useClass: BoundOperatorPolicy },
    { provide: SUPPLY_TENANCY_POLICY, useClass: BoundSupplyTenancyPolicy },
    { provide: ZONE_TELEMETRY_POLICY, useClass: BoundZoneTelemetryPolicy },
  ],
  exports: [ALLOWED_ORG_TYPES, OPERATOR_POLICY, SUPPLY_TENANCY_POLICY, ZONE_TELEMETRY_POLICY],
})
export class EditionModule {}
