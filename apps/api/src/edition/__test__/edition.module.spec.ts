import pluginsConfig from '@hydrahost/plugins-config';
import { PLUGIN_GATE_BUS } from '@hydrahost/plugin-sdk';
import type { Type } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { OPERATOR_POLICY, type OperatorPolicy } from '../../common/authz/operator-policy';
import { SUPPLY_TENANCY_POLICY } from '../../common/authz/supply-tenancy-policy';
import { ALLOWED_ORG_TYPES } from '../../organizations/organizations.tokens';
import { pluginContractWiring } from '../../plugin-host/contract-collector';
import { ZONE_TELEMETRY_POLICY, type ZoneTelemetryPolicy } from '../../zones/zone-telemetry-policy';
import {
  BoundOperatorPolicy,
  BoundOrgTypePolicy,
  BoundSupplyTenancyPolicy,
  BoundZoneTelemetryPolicy,
} from '../bound-policies';
import {
  composeEdition,
  CORE_DEFINITIONS,
  policyTable,
  STAND_IN_ID,
  StandInPolicyModule,
} from './policy-bindings.fixture';

const managedBackend = pluginsConfig.find((entry) => entry.plugin.id === 'managed-edition')?.plugin;

function moduleClassOf(loaded: { default: Type<unknown> } | Type<unknown>): Type<unknown> {
  return typeof loaded === 'function' ? loaded : loaded.default;
}

describe('EditionModule', () => {
  it('binds each edition token to its contract delegate', async () => {
    const moduleRef = await composeEdition({ provider: null });

    expect(moduleRef.get(OPERATOR_POLICY)).toBeInstanceOf(BoundOperatorPolicy);
    expect(moduleRef.get(ALLOWED_ORG_TYPES)).toBeInstanceOf(BoundOrgTypePolicy);
    expect(moduleRef.get(SUPPLY_TENANCY_POLICY)).toBeInstanceOf(BoundSupplyTenancyPolicy);
    expect(moduleRef.get(ZONE_TELEMETRY_POLICY)).toBeInstanceOf(BoundZoneTelemetryPolicy);
  });

  it('denies a designated org before listen when a plugin module provides the operator policy', async () => {
    const moduleRef = await composeEdition({ provider: STAND_IN_ID, modules: [StandInPolicyModule] });

    expect(moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: true })).toBe(false);
  });

  it.skipIf(managedBackend?.backendModule === undefined)(
    'denies a designated org and closes the hub telemetry tab through the managed-edition module and the collector',
    async () => {
      const thunk = managedBackend?.backendModule;
      if (thunk === undefined) return;
      const moduleRef = await composeEdition({
        provider: 'managed-edition',
        modules: [
          {
            module: moduleClassOf(await thunk()),
            providers: [
              { provide: PLUGIN_GATE_BUS, useValue: {} },
              pluginContractWiring(
                'managed-edition',
                { provides: managedBackend?.provides },
                policyTable('managed-edition'),
                CORE_DEFINITIONS,
              ).collector,
            ],
          },
        ],
      });

      expect(moduleRef.get<OperatorPolicy>(OPERATOR_POLICY).isInstanceOperator({ isInstanceOperator: true })).toBe(
        false,
      );
      expect(moduleRef.get<ZoneTelemetryPolicy>(ZONE_TELEMETRY_POLICY).hubTabEnabled()).toBe(false);
    },
  );
});
