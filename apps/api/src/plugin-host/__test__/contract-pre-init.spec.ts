// proves the hello-world greeter attaches while the testing module compiles, so a host consumer reads it
// in onModuleInit before any listen, and a plugin module without provideContract fails the compile.
import { HelloWorldModule } from '@hydrahost/plugin-hello-world/backend';
import {
  getPluginConfigToken,
  PLUGIN_CONTRACTS,
  PLUGIN_PRISMA_CLIENT,
  PLUGIN_SCHEMA_DB,
  type PluginContracts,
} from '@hydrahost/plugin-sdk';
import { type ContractBindingTable } from '@hydrahost/plugins-config';
import { Global, Inject, Injectable, Module, type DynamicModule, type OnModuleInit, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { pluginContractWiring } from '../contract-collector';
import {
  contractDefinitionMap,
  HOST_CONTRACT_REGISTRY,
  HostContractRegistry,
} from '../host-contract-registry';

const GREETER = 'hello-world/greeter/v1';
const HELLO_WORLD_CONFIG = getPluginConfigToken('hello-world');

const table: ContractBindingTable = {
  rows: [
    {
      contract: GREETER,
      cardinality: 'one',
      runsOn: 'hub',
      provider: 'hello-world',
      candidates: ['hello-world'],
      reason: 'only-candidate',
      definedBy: 'hello-world',
      slots: [],
    },
  ],
  problems: [],
  configFile: undefined,
};

const definitions = contractDefinitionMap([{ id: GREETER, cardinality: 'one', runsOn: 'hub' }]);

@Global()
@Module({
  providers: [
    { provide: HOST_CONTRACT_REGISTRY, useFactory: () => new HostContractRegistry(table, definitions) },
    { provide: PLUGIN_PRISMA_CLIENT, useValue: {} },
    { provide: PLUGIN_SCHEMA_DB, useValue: {} },
    { provide: HELLO_WORLD_CONFIG, useValue: { messagePrefix: '> ' } },
  ],
  exports: [HOST_CONTRACT_REGISTRY, PLUGIN_PRISMA_CLIENT, PLUGIN_SCHEMA_DB, HELLO_WORLD_CONFIG],
})
class HostStubModule {}

@Injectable()
class EarlyReader implements OnModuleInit {
  greeting: string | undefined;

  constructor(@Inject(HOST_CONTRACT_REGISTRY) private readonly contracts: HostContractRegistry) {}

  onModuleInit(): void {
    this.greeting = this.contracts.get(GREETER)?.greet('operator');
  }
}

@Module({ providers: [EarlyReader] })
class HostConsumerModule {}

@Injectable()
class PluginProbe {
  constructor(@Inject(PLUGIN_CONTRACTS) readonly contracts: PluginContracts) {}
}

@Module({})
class BareHelloWorldModule {}

function scopedPlugin(moduleClass: Type<unknown>): DynamicModule {
  const wiring = pluginContractWiring('hello-world', { provides: [GREETER] }, table, definitions);
  return { module: moduleClass, imports: [wiring.contractsModule], providers: [wiring.collector, PluginProbe] };
}

describe('contract implementations at module creation', () => {
  it('attaches the hello-world greeter before a host consumer reads it in onModuleInit', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HostStubModule, scopedPlugin(HelloWorldModule), HostConsumerModule],
    }).compile();
    await moduleRef.init();

    expect(moduleRef.get(EarlyReader).greeting).toBe('> hello, operator');
    await moduleRef.close();
  });

  it('hands the plugin a view of the contracts it declares', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [HostStubModule, scopedPlugin(HelloWorldModule)],
    }).compile();
    const probe = moduleRef.get(PluginProbe, { strict: false });

    expect(probe.contracts.provider(GREETER)).toBe('hello-world');
    expect(probe.contracts.get(GREETER)?.greet('author')).toBe('> hello, author');
    await moduleRef.close();
  });

  it('fails the compile when the plugin module has no provideContract for a contract it provides', async () => {
    await expect(
      Test.createTestingModule({ imports: [HostStubModule, scopedPlugin(BareHelloWorldModule)] }).compile(),
    ).rejects.toThrow(
      "plugin hello-world provides \"hello-world/greeter/v1\", but its backend module has no provider for it. Add provideContract('hello-world/greeter/v1', <Class>) to its providers",
    );
  });
});
