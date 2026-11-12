import { CORE_CONTRACTS, type ContractDefinition } from '@hydrahost/plugin-sdk';
import pluginsConfig, { contractBindings } from '@hydrahost/plugins-config';
import { Global, Module } from '@nestjs/common';

import { contractDefinitionMap, HOST_CONTRACT_REGISTRY, HostContractRegistry } from './host-contract-registry';

export const hubContractDefinitions = contractDefinitionMap([
  ...Object.values<ContractDefinition>(CORE_CONTRACTS),
  ...pluginsConfig.filter((entry) => entry.enabled).flatMap((entry) => entry.plugin.defines ?? []),
]);

@Global()
@Module({
  providers: [
    {
      provide: HOST_CONTRACT_REGISTRY,
      // one registry per app: a second app in the same process starts with no attached implementations
      useFactory: () => new HostContractRegistry(contractBindings, hubContractDefinitions),
    },
  ],
  exports: [HOST_CONTRACT_REGISTRY],
})
export class ContractRegistryModule {}
