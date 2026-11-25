import type { PrismaClient } from '@repo/database';
import type { ChangelogAuditActor } from '@repo/database/changelog-audit';
import { CHANGELOG_AUDIT_TRANSACTION, createChangelogAuditExtension } from '@repo/database/extensions/changelog-audit';
import { macAddressExtension } from '@repo/database/extensions/mac-address';
import { createDeviceEffectsExtension } from './device-effects.extension';

export type DeviceEffectsDeps = Omit<Parameters<typeof createDeviceEffectsExtension>[0], 'baseClient'>;

// The one extension chain for the hub client, shared with the composition int-spec so the tested chain is the
// shipped chain. Prisma 7 runs the first $extends hook first, so effects stays ahead of the audit short-circuit.
export function composeAuditedClient(
  baseClient: PrismaClient,
  effects: DeviceEffectsDeps,
  lookup: () => ChangelogAuditActor | null,
) {
  return baseClient
    .$extends(macAddressExtension)
    .$extends(createDeviceEffectsExtension({ ...effects, baseClient }))
    .$extends(
      createChangelogAuditExtension(
        (fn) => baseClient.$transaction((tx) => fn(tx), CHANGELOG_AUDIT_TRANSACTION),
        lookup,
      ),
    );
}
