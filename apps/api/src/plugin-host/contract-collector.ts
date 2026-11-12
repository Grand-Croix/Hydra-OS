import { type ContractDeclarations, type ContractDefinition, PLUGIN_CONTRACTS } from '@hydrahost/plugin-sdk';
import { type ContractBindingTable } from '@hydrahost/plugins-config';
import { type DynamicModule, type Provider } from '@nestjs/common';

import {
  declaredContractIds,
  expectedImplementations,
  HOST_CONTRACT_REGISTRY,
  type HostContractRegistry,
} from './host-contract-registry';

export interface PluginContractWiring {
  contractsModule: DynamicModule;
  collector: Provider;
}

export function pluginContractWiring(
  pluginId: string,
  declarations: ContractDeclarations,
  table: ContractBindingTable,
  definitions: ReadonlyMap<string, ContractDefinition>,
): PluginContractWiring {
  const expected = expectedImplementations(table, definitions, pluginId);
  const declared = declaredContractIds(declarations);
  const ScopedContractsModule = class {};
  Object.defineProperty(ScopedContractsModule, 'name', { value: `ScopedContractsModule(${pluginId})` });
  return {
    contractsModule: {
      module: ScopedContractsModule,
      providers: [
        {
          provide: PLUGIN_CONTRACTS,
          useFactory: (registry: HostContractRegistry) => registry.scopedFor(pluginId, declared),
          inject: [HOST_CONTRACT_REGISTRY],
        },
      ],
      exports: [PLUGIN_CONTRACTS],
    },
    collector: {
      provide: Symbol.for(`@hydrahost/plugin-host/CONTRACT_COLLECTOR/${pluginId}`),
      // runs while Nest creates the module, so every implementation is attached before any lifecycle hook reads it
      useFactory: (registry: HostContractRegistry, ...instances: unknown[]) => {
        registry.attach(pluginId, expected, instances);
        return expected.length;
      },
      inject: [HOST_CONTRACT_REGISTRY, ...expected.map(({ token }) => ({ token, optional: true }))],
    },
  };
}
