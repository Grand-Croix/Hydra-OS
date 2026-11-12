// pins the api-client plugin status schema to the report that plugins-config builds, so a field that
// one side adds, drops or makes optional fails typecheck. The hub adds bindings and notices itself.
import type { pluginStatus } from '@hydrahost/plugins-config';
import type { PluginStatus } from '@repo/api-client';
import { expectTypeOf, it } from 'vitest';

it('keeps the api-client plugin status equal to the plugins-config report plus the hub fields', () => {
  expectTypeOf<Omit<PluginStatus, 'bindings' | 'notices'>>().toEqualTypeOf<typeof pluginStatus>();
});
