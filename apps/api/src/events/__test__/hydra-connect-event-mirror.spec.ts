// The hydra-connect plugin mirrors core's BrokkrEventMap; here both augment one interface, so tsc
// rejects any mirrored payload that differs from core's (TS2717). Names are checked in the plugin.
import type { BrokkrEventMap } from '@hydrahost/plugin-sdk';
import type { LifecycleFailureReason } from '@repo/lifecycle';
import 'src/events/brokkr-events.types';
import type {} from '../../../../../packages/plugins/hydra-connect/backend/brokkr-events.types';
import { expectTypeOf, it } from 'vitest';

it('merges the plugin mirror into core events without a conflicting payload', () => {
  expectTypeOf<BrokkrEventMap['lifecycle.failed']['reason']>().toEqualTypeOf<LifecycleFailureReason>();
});
