// The hydra-connect plugin mirrors core's HydraOsEventMap; here both augment one interface, so tsc
// rejects any mirrored payload that differs from core's (TS2717). Names are checked in the plugin.
import type { HydraOsEventMap } from '@hydrahost/plugin-sdk';
import type { LifecycleFailureReason } from '@repo/lifecycle';
import 'src/events/hydraos-events.types';
import type {} from '../../../../../packages/plugins/hydra-connect/backend/hydraos-events.types';
import { expectTypeOf, it } from 'vitest';

it('merges the plugin mirror into core events without a conflicting payload', () => {
  expectTypeOf<HydraOsEventMap['lifecycle.failed']['reason']>().toEqualTypeOf<LifecycleFailureReason>();
});
