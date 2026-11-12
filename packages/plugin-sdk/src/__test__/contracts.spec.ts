import { describe, expect, it } from 'vitest';

import { defineContract, getContractToken, provideContract } from '../contracts';
import type { ContractDefinition } from '../contracts';
import { defineFrontendPlugin } from '../define-frontend-plugin';
import { defineManifest } from '../define-manifest';
import { definePlugin } from '../define-plugin';
import { PLUGIN_CONTRACTS } from '../plugin-contracts';

class AcmeGreeter {
  greet(name: string): string {
    return `hello ${name}`;
  }
}

declare module '../contracts' {
  interface PluginContractImplementations {
    'acme/greeter/v1': AcmeGreeter;
  }
}

const greeter: ContractDefinition<'acme/greeter/v1'> = { id: 'acme/greeter/v1', cardinality: 'one', runsOn: 'hub' };

describe('defineContract', () => {
  it('returns the definition it receives', () => {
    expect(defineContract(greeter)).toBe(greeter);
  });
});

describe('getContractToken', () => {
  it('returns the shared symbol of an unkeyed contract', () => {
    expect(getContractToken('acme/greeter/v1')).toBe(Symbol.for('@hydrahost/plugin-sdk/contract/acme/greeter/v1'));
  });

  it('gives each key of a keyed contract its own symbol', () => {
    expect(getContractToken('hydraos/east-west-fabric/v1', 'INFINIBAND')).toBe(
      Symbol.for('@hydrahost/plugin-sdk/contract/hydraos/east-west-fabric/v1#INFINIBAND'),
    );
    expect(getContractToken('hydraos/east-west-fabric/v1', 'INFINIBAND')).not.toBe(
      getContractToken('hydraos/east-west-fabric/v1'),
    );
  });
});

describe('provideContract', () => {
  it('aliases the contract token to the implementation class', () => {
    expect(provideContract('acme/greeter/v1', AcmeGreeter)).toEqual({
      provide: getContractToken('acme/greeter/v1'),
      useExisting: AcmeGreeter,
    });
  });

  it('uses the keyed token when a key is given', () => {
    expect(provideContract('acme/greeter/v1', AcmeGreeter, { key: 'EAST' })).toEqual({
      provide: getContractToken('acme/greeter/v1', 'EAST'),
      useExisting: AcmeGreeter,
    });
  });
});

describe('core contracts', () => {
  it('exposes the scoped contracts token as a shared symbol', () => {
    expect(PLUGIN_CONTRACTS).toBe(Symbol.for('@hydrahost/plugin-sdk/PLUGIN_CONTRACTS'));
  });
});

describe('contract declarations', () => {
  it('reach both halves when they spread one manifest', () => {
    const shared = defineManifest({
      id: 'acme',
      version: '1.0.0',
      defines: [greeter],
      provides: ['acme/greeter/v1'],
      requires: ['acme/greeter/v1'],
    });
    const backend = definePlugin({ ...shared });
    const frontend = defineFrontendPlugin({ ...shared, frontend: async () => ({}) });

    expect(backend.provides).toEqual(['acme/greeter/v1']);
    expect(backend.defines).toEqual([greeter]);
    expect(frontend).toMatchObject({ id: 'acme', provides: ['acme/greeter/v1'], requires: ['acme/greeter/v1'] });
  });
});
