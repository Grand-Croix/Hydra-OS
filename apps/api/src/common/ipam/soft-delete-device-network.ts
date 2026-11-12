import { Prisma } from '@repo/database';
import { retireIpsOnInterfaces, softDeleteDeviceCables } from '@repo/device-domain';
import { DeviceSecretActor } from 'src/device-secret/device-secret-audit.service';
import { DeviceSecretService } from 'src/device-secret/device-secret.service';

/** What dies with a device, in its tombstone transaction after the Device stamp: cables, interfaces and IPs, secrets. */
export async function softDeleteDeviceNetworkAndSecrets(
  tx: Prisma.TransactionClient,
  deviceSecretService: DeviceSecretService,
  deviceId: string,
  actor: DeviceSecretActor,
  cause: string,
  now: Date,
): Promise<void> {
  await softDeleteDeviceCables(tx, [deviceId]);
  const ifaces = await tx.interface.findMany({ where: { deviceId, deletedAt: null }, select: { id: true } });
  const ifaceIds = ifaces.map((i) => i.id);
  await retireIpsOnInterfaces(tx, ifaceIds, now);
  await tx.interface.updateMany({ where: { deviceId, deletedAt: null }, data: { deletedAt: now } });
  await deviceSecretService.invalidateAll(deviceId, actor, cause, tx);
}
