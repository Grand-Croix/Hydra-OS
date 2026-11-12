// Proves the DeviceToken PENDING migrations: the enum value is usable after its own migration, and at most
// one PENDING token exists per (device, context) while ACTIVE and other contexts are unaffected.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DeviceTokenAuditEventType,
  DeviceTokenContext,
  DeviceTokenStatus,
  createPrismaClient,
  type PrismaClient,
} from '../index.js';
import { PG_UNIQUE_VIOLATION, extractPgErrorCode } from './test-utils.js';

const connectionString = process.env.DATABASE_URL;
const UNIQUE = new RegExp(`^(${PG_UNIQUE_VIOLATION}|P2002)$`);

describe.skipIf(!connectionString)('DeviceToken one-pending-per-context partial unique index', () => {
  let prisma: PrismaClient;
  const createdDeviceIds: string[] = [];

  beforeAll(() => {
    prisma = createPrismaClient({ connectionString: connectionString! });
  });

  afterAll(async () => {
    await prisma.device.deleteMany({ where: { id: { in: createdDeviceIds } } });
    await prisma.$disconnect();
  });

  const makeDevice = async (name: string) => {
    const device = await prisma.device.create({ data: { name } });
    createdDeviceIds.push(device.id);
    return device.id;
  };

  const makeToken = (
    deviceId: string,
    status: DeviceTokenStatus,
    context: DeviceTokenContext = DeviceTokenContext.DEPLOYMENT_OS,
  ) =>
    prisma.deviceToken.create({
      data: {
        deviceId,
        context,
        status,
        tokenHash: `hash-${Math.random()}`,
        displayId: `disp-${Math.random()}`,
        jobId: `job-${Math.random()}`,
      },
    });

  it('stores a pending token with its job id and a promoted audit event', async () => {
    const deviceId = await makeDevice('device-token-pending-store');
    const token = await makeToken(deviceId, DeviceTokenStatus.PENDING);
    const event = await prisma.deviceTokenAuditEvent.create({
      data: { tokenId: token.id, event: DeviceTokenAuditEventType.PROMOTED },
    });

    expect(token.status).toBe(DeviceTokenStatus.PENDING);
    expect(token.jobId).toMatch(/^job-/);
    expect(event.event).toBe(DeviceTokenAuditEventType.PROMOTED);
  });

  it('rejects a second pending token for the same device and context', async () => {
    const deviceId = await makeDevice('device-token-pending-dup');
    await makeToken(deviceId, DeviceTokenStatus.PENDING);

    const error = await makeToken(deviceId, DeviceTokenStatus.PENDING)
      .then(() => null)
      .catch((e: unknown) => e);

    expect(error, 'expected unique violation for a second PENDING token').not.toBeNull();
    expect(extractPgErrorCode(error)).toMatch(UNIQUE);
  });

  it('lets a pending token sit beside the active token it will replace', async () => {
    const deviceId = await makeDevice('device-token-pending-active');
    await makeToken(deviceId, DeviceTokenStatus.ACTIVE);

    await expect(makeToken(deviceId, DeviceTokenStatus.PENDING)).resolves.toBeDefined();
  });

  it('allows one pending token per context on the same device', async () => {
    const deviceId = await makeDevice('device-token-pending-contexts');
    await makeToken(deviceId, DeviceTokenStatus.PENDING, DeviceTokenContext.DEPLOYMENT_OS);

    await expect(makeToken(deviceId, DeviceTokenStatus.PENDING, DeviceTokenContext.BROKKR_LIVE)).resolves.toBeDefined();
  });

  it('allows pending tokens on different devices', async () => {
    const a = await makeDevice('device-token-pending-a');
    const b = await makeDevice('device-token-pending-b');
    await makeToken(a, DeviceTokenStatus.PENDING);

    await expect(makeToken(b, DeviceTokenStatus.PENDING)).resolves.toBeDefined();
  });

  it('keys the index on device and context, filtered to pending rows only', async () => {
    const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'device_token_one_pending_per_context'
    `;

    expect(rows).toHaveLength(1);
    expect(rows[0]?.indexdef).toContain('UNIQUE INDEX');
    expect(rows[0]?.indexdef).toContain('("deviceId", context)');
    expect(rows[0]?.indexdef).toContain(`WHERE (status = 'PENDING'::"DeviceTokenStatus")`);
  });
});
