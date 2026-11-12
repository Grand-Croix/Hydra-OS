import { ActiveRecordRegistry } from '@repo/active-record';
import { DeviceTestRun, DeviceTestStatus, DeviceTestType, Prisma } from '@repo/database';

type RawQueryClient = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Workaround for https://github.com/prisma/prisma/issues/28740 — Prisma 7 drops LIMIT from nested `take` includes, so the naive include loads every historical run. */
async function loadLatestHealthRunsByDeviceId(
  deviceIds: string[],
  client: RawQueryClient = ActiveRecordRegistry.client,
): Promise<Map<string, DeviceTestRun>> {
  if (deviceIds.length === 0) {
    return new Map();
  }

  // The latest GPU validation decides health; a device never validated keeps its latest burn-in.
  const rows = await client.$queryRaw<DeviceTestRun[]>`
    SELECT DISTINCT ON ("deviceId") *
    FROM "DeviceTestRun"
    WHERE "type" IN (
        ${DeviceTestType.GpuValidation}::"DeviceTestType",
        ${DeviceTestType.GpuBurnIn}::"DeviceTestType"
      )
      AND "status" = ${DeviceTestStatus.Completed}::"DeviceTestStatus"
      AND "deviceId" = ANY(${deviceIds}::text[])
    ORDER BY "deviceId", ("type" = ${DeviceTestType.GpuValidation}::"DeviceTestType") DESC, "endTime" DESC NULLS LAST
  `;

  return new Map(rows.map((row) => [row.deviceId, row]));
}

export async function attachLatestHealthRuns<T extends { id: string; deviceTestRuns?: DeviceTestRun[] }>(
  devices: T[],
): Promise<void> {
  if (devices.length === 0) return;

  const latestByDeviceId = await loadLatestHealthRunsByDeviceId(devices.map((d) => d.id));

  for (const device of devices) {
    const latest = latestByDeviceId.get(device.id);
    device.deviceTestRuns = latest ? [latest] : [];
  }
}

/** The devices `ServerSpecHelper.isHealthy` reports unhealthy: their latest completed health run did not pass. */
export async function unhealthyDeviceIds(deviceIds: string[], client?: RawQueryClient): Promise<string[]> {
  const latestByDeviceId = await loadLatestHealthRunsByDeviceId(deviceIds, client);
  return deviceIds.filter((id) => {
    const latest = latestByDeviceId.get(id);
    return latest !== undefined && !latest.testPassed;
  });
}
