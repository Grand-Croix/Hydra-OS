// Pins the Symbol.for registry keys of the deprecated token aliases. A plugin built against an
// older SDK holds the old symbol; the host resolves the new export. If the keys drift apart, the
// plugin's registration lands under a symbol nothing reads, and it fails silently at runtime.
import { describe, expect, expectTypeOf, it } from 'vitest';

import { BRIDGE_AGENT_DISPATCH, ZONE_CONTROLLER_AGENT_DISPATCH } from '../zctrl-dispatch';
import { BRIDGE_PLUGIN_KV, ZONE_CONTROLLER_PLUGIN_KV } from '../zctrl-kv';
import {
  BRIDGE_PLUGIN_SAGAS,
  PLUGIN_BRIDGE_RESULTS,
  PLUGIN_BRIDGE_SAGAS,
  PLUGIN_ZONE_CONTROLLER_RESULTS,
  PLUGIN_ZONE_CONTROLLER_SAGAS,
  ZONE_CONTROLLER_PLUGIN_SAGAS,
} from '../zctrl-sagas';

describe('plugin token registry keys', () => {
  it('keeps the agent dispatch token on its shipped registry key', () => {
    expect(ZONE_CONTROLLER_AGENT_DISPATCH).toBe(Symbol.for('@hydrahost/plugin-sdk/BRIDGE_AGENT_DISPATCH'));
    expect(BRIDGE_AGENT_DISPATCH).toBe(ZONE_CONTROLLER_AGENT_DISPATCH);
  });

  it('keeps the plugin kv token on its shipped registry key', () => {
    expect(ZONE_CONTROLLER_PLUGIN_KV).toBe(Symbol.for('@hydrahost/plugin-sdk/BRIDGE_PLUGIN_KV'));
    expect(BRIDGE_PLUGIN_KV).toBe(ZONE_CONTROLLER_PLUGIN_KV);
  });

  it('keeps the saga tokens on their shipped registry keys', () => {
    expect(PLUGIN_ZONE_CONTROLLER_SAGAS).toBe(Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_SAGAS'));
    expect(PLUGIN_ZONE_CONTROLLER_RESULTS).toBe(Symbol.for('@hydrahost/plugin-sdk/PLUGIN_BRIDGE_RESULTS'));
    expect(ZONE_CONTROLLER_PLUGIN_SAGAS).toBe(Symbol.for('@hydrahost/plugin-sdk/BRIDGE_PLUGIN_SAGAS'));

    expect(PLUGIN_BRIDGE_SAGAS).toBe(PLUGIN_ZONE_CONTROLLER_SAGAS);
    expect(PLUGIN_BRIDGE_RESULTS).toBe(PLUGIN_ZONE_CONTROLLER_RESULTS);
    expect(BRIDGE_PLUGIN_SAGAS).toBe(ZONE_CONTROLLER_PLUGIN_SAGAS);
  });

  // Run-time identity only: vitest does not type-check this file. The type guard is `check:pack`,
  // which compiles the same keys in a consumer outside the workspace.
  it('keeps each deprecated token the same symbol as its new token, indexing the same property', () => {
    interface ByOldToken {
      [BRIDGE_AGENT_DISPATCH]: 'dispatch';
      [BRIDGE_PLUGIN_KV]: 'kv';
      [PLUGIN_BRIDGE_SAGAS]: 'sagas';
      [PLUGIN_BRIDGE_RESULTS]: 'results';
      [BRIDGE_PLUGIN_SAGAS]: 'plugin sagas';
    }
    expectTypeOf(BRIDGE_AGENT_DISPATCH).toEqualTypeOf<typeof ZONE_CONTROLLER_AGENT_DISPATCH>();
    expectTypeOf(BRIDGE_PLUGIN_KV).toEqualTypeOf<typeof ZONE_CONTROLLER_PLUGIN_KV>();
    expectTypeOf(PLUGIN_BRIDGE_SAGAS).toEqualTypeOf<typeof PLUGIN_ZONE_CONTROLLER_SAGAS>();
    expectTypeOf(PLUGIN_BRIDGE_RESULTS).toEqualTypeOf<typeof PLUGIN_ZONE_CONTROLLER_RESULTS>();
    expectTypeOf(BRIDGE_PLUGIN_SAGAS).toEqualTypeOf<typeof ZONE_CONTROLLER_PLUGIN_SAGAS>();
    expectTypeOf<ByOldToken[typeof ZONE_CONTROLLER_PLUGIN_KV]>().toEqualTypeOf<'kv'>();
    const byToken: Partial<ByOldToken> = { [BRIDGE_PLUGIN_KV]: 'kv' };
    expect(byToken[ZONE_CONTROLLER_PLUGIN_KV]).toBe('kv');

    const pairs: ReadonlyArray<readonly [symbol, symbol]> = [
      [BRIDGE_AGENT_DISPATCH, ZONE_CONTROLLER_AGENT_DISPATCH],
      [BRIDGE_PLUGIN_KV, ZONE_CONTROLLER_PLUGIN_KV],
      [PLUGIN_BRIDGE_SAGAS, PLUGIN_ZONE_CONTROLLER_SAGAS],
      [PLUGIN_BRIDGE_RESULTS, PLUGIN_ZONE_CONTROLLER_RESULTS],
      [BRIDGE_PLUGIN_SAGAS, ZONE_CONTROLLER_PLUGIN_SAGAS],
    ];
    expect(pairs).toHaveLength(5);
    for (const [deprecated, current] of pairs) {
      expect({ [deprecated]: 'value' }[current]).toBe('value');
    }
  });
});
