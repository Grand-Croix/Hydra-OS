// proves the contract guides name the runtime contract exports of the built sdk, and that provideContract
// still returns the token entry the guides describe.
import { defineContract, getContractToken, PLUGIN_CONTRACTS, provideContract } from '@hydrahost/plugin-sdk';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const GUIDES = ['CONTRIBUTING-PLUGINS.md', 'apps/docs/content/extend/writing-a-plugin.mdx'];
const RUNTIME = { defineContract, getContractToken, PLUGIN_CONTRACTS, provideContract };

test('each contract guide names every runtime contract export of the sdk', () => {
  for (const [name, value] of Object.entries(RUNTIME)) {
    assert.notEqual(value, undefined, `${name} is not an sdk export`);
    for (const guide of GUIDES) {
      assert.ok(readFileSync(join(ROOT, guide), 'utf8').includes(name), `${guide} does not name ${name}`);
    }
  }
});

test('provideContract returns the token entry that the guides describe', () => {
  class Greeter {}

  assert.deepEqual(provideContract('hello-world/greeter/v1', Greeter), {
    provide: getContractToken('hello-world/greeter/v1'),
    useExisting: Greeter,
  });
  assert.deepEqual(provideContract('hydraos/east-west-fabric/v1', Greeter, { key: 'INFINIBAND' }), {
    provide: getContractToken('hydraos/east-west-fabric/v1', 'INFINIBAND'),
    useExisting: Greeter,
  });
});
