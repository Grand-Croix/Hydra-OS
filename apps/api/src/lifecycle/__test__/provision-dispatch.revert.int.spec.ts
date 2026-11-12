import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ActiveRecordRegistry } from '@repo/active-record';
import {
  createPrismaClient,
  DeploymentType,
  DeviceRole,
  DeviceStatus,
  LayerKind,
  LayerSelectionType,
  type PrismaClient,
  ServerLifecycleStatus,
} from '@repo/database';
import { LIFECYCLE_LIVE_BOOT_SLUG } from '@repo/utils';
import { randomUUID } from 'node:crypto';
import { DeviceRecordPublisher } from 'src/brokkr-bridge/device-record/device-record-publisher.service';
import { LifecyclePreparationService } from 'src/brokkr-bridge/lifecycle/lifecycle-preparation.service';
import { BridgeProvisionService } from 'src/brokkr-bridge/lifecycle/provision.service';
import { NetplanRedisWriterService } from 'src/brokkr-bridge/netplan/netplan-redis-writer.service';
import { ConfigAtomWriter } from 'src/common/redis/config-atom-writer.service';
import { PrismaClient as InjectedPrismaClient } from 'src/prisma/prisma.client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProvisionDispatcher, type ProvisionDispatchParams } from '../operations/provision-dispatch';

const skip = !process.env.DATABASE_URL;

const ORG_ID = randomUUID();
const ZONE_ID = randomUUID();
const USER_ID = randomUUID();
const LIVE_GROUP_SLUG = `dispatch-revert-live-${ORG_ID}`;

let prisma: PrismaClient;
let dispatcher: ProvisionDispatcher;
let deviceId: string;
let serverId: string;
let discoveryLayerId: string;
let createdDiscoveryLayer = false;
const provisionDevice = vi.fn();
const writeForDevice = vi.fn();

function params(): ProvisionDispatchParams {
  return {
    deviceId,
    jobId: randomUUID(),
    deploymentName: 'dispatch-revert',
    operatingSystemSlug: 'debian-13',
    diskLayouts: [],
    pubkeys: [],
    cloudInit: null,
    ipxeUrl: null,
    customizations: null,
    passwordHash: null,
    deploymentId: null,
  };
}

async function lifecycleStatus(): Promise<ServerLifecycleStatus> {
  const server = await prisma.server.findUniqueOrThrow({ where: { deviceId } });
  return server.lifecycleStatus;
}

async function setStatus(lifecycleStatus: ServerLifecycleStatus): Promise<void> {
  await prisma.server.update({ where: { deviceId }, data: { lifecycleStatus } });
}

async function openDeployment(rescueLayerId: string | null) {
  return prisma.deployment.create({
    data: {
      startDate: new Date(),
      type: DeploymentType.SELF_SERVICE,
      serverId,
      deployerId: USER_ID,
      customerId: ORG_ID,
      rescueLayerId,
    },
  });
}

beforeAll(async () => {
  if (skip) return;

  prisma = createPrismaClient({ connectionString: process.env.DATABASE_URL ?? '' });
  await prisma.$connect();
  ActiveRecordRegistry.configureForTest(prisma, null);
  await prisma.organization.create({
    data: { id: ORG_ID, name: `dispatch-revert-org-${ORG_ID}`, tenantType: 'SupplyCustomer' },
  });
  await prisma.user.create({ data: { id: USER_ID, email: `dispatch-revert-${USER_ID}@example.com` } });
  await prisma.zone.create({ data: { id: ZONE_ID, name: `dispatch-revert-zone-${ZONE_ID}`, organizationId: ORG_ID } });
  const device = await prisma.device.create({
    data: {
      name: `dispatch-revert-${randomUUID()}`,
      role: DeviceRole.Server,
      status: DeviceStatus.ACTIVE,
      zoneId: ZONE_ID,
      supplierId: ORG_ID,
      server: { create: { lifecycleStatus: ServerLifecycleStatus.INVENTORY } },
    },
    include: { server: true },
  });
  deviceId = device.id;
  serverId = device.server?.id ?? '';

  const existing = await prisma.layer.findUnique({ where: { slug: LIFECYCLE_LIVE_BOOT_SLUG } });
  createdDiscoveryLayer = !existing;
  discoveryLayerId =
    existing?.id ??
    (
      await prisma.layer.create({
        data: {
          slug: LIFECYCLE_LIVE_BOOT_SLUG,
          name: 'Brokkr Live (discovery)',
          kind: LayerKind.LIVE,
          layerGroup: {
            create: {
              slug: LIVE_GROUP_SLUG,
              name: 'dispatch-revert live',
              selectionType: LayerSelectionType.SINGLE_SELECT,
            },
          },
        },
      })
    ).id;

  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() };
  const module = await Test.createTestingModule({
    providers: [
      ProvisionDispatcher,
      LifecyclePreparationService,
      { provide: InjectedPrismaClient, useValue: prisma },
      { provide: BridgeProvisionService, useValue: { provisionDevice } },
      { provide: NetplanRedisWriterService, useValue: { deleteDeploy: vi.fn() } },
      { provide: DeviceRecordPublisher, useValue: { writeForDevice } },
      { provide: ConfigAtomWriter, useValue: { delKey: vi.fn() } },
      { provide: `LoggerService${LifecyclePreparationService.name}`, useValue: logger },
    ],
  }).compile();
  dispatcher = module.get(ProvisionDispatcher);
}, 60_000);

beforeEach(async () => {
  if (skip) return;
  vi.clearAllMocks();
  writeForDevice.mockResolvedValue({ written: true });
  await prisma.deployment.deleteMany({ where: { serverId } });
  await setStatus(ServerLifecycleStatus.INVENTORY);
  await prisma.device.update({ where: { id: deviceId }, data: { lastJobId: null } });
});

afterAll(async () => {
  if (skip) return;

  await prisma.deployment.deleteMany({ where: { serverId } });
  await prisma.server.deleteMany({ where: { deviceId } });
  await prisma.device.deleteMany({ where: { zoneId: ZONE_ID } });
  await prisma.zone.deleteMany({ where: { id: ZONE_ID } });
  await prisma.user.deleteMany({ where: { id: USER_ID } });
  await prisma.organization.deleteMany({ where: { id: ORG_ID } });
  if (createdDiscoveryLayer) {
    await prisma.layer.delete({ where: { id: discoveryLayerId } });
    await prisma.layerGroup.deleteMany({ where: { slug: LIVE_GROUP_SLUG } });
  }
  await prisma.$disconnect();
}, 60_000);

describe.skipIf(skip)('ProvisionDispatcher failure before the saga is enqueued (real database)', () => {
  it('puts a server that failed its provision back in INVENTORY and republishes device_record', async () => {
    provisionDevice.mockRejectedValueOnce(new BadRequestException('No active LayerArtifact'));

    await expect(dispatcher.dispatch(params())).rejects.toThrow('No active LayerArtifact');

    expect(await lifecycleStatus()).toBe(ServerLifecycleStatus.INVENTORY);
    expect(writeForDevice).toHaveBeenCalledTimes(2);
  });

  it('restores the status a reprovisioned server had, not INVENTORY', async () => {
    await setStatus(ServerLifecycleStatus.PROVISIONED);
    await openDeployment(null);
    provisionDevice.mockRejectedValueOnce(new BadRequestException('No active base artifact'));

    await expect(dispatcher.dispatch({ ...params(), status: 'reprovisioning' })).rejects.toThrow(
      'No active base artifact',
    );

    expect(await lifecycleStatus()).toBe(ServerLifecycleStatus.PROVISIONED);
  });

  it("clears the reprovisioned deployment's brokkr-discovery boot target before republishing, keeping it open", async () => {
    await setStatus(ServerLifecycleStatus.PROVISIONED);
    const deployment = await openDeployment(null);
    const rescueLayerId = async () =>
      (await prisma.deployment.findUniqueOrThrow({ where: { id: deployment.id } })).rescueLayerId;
    let rescueAtFailure: string | null | undefined;
    let rescueAtRepublish: string | null | undefined;
    provisionDevice.mockImplementationOnce(async () => {
      rescueAtFailure = await rescueLayerId();
      writeForDevice.mockImplementationOnce(async () => {
        rescueAtRepublish = await rescueLayerId();
        return { written: true };
      });
      throw new BadRequestException('No active base artifact');
    });

    await expect(dispatcher.dispatch({ ...params(), status: 'reprovisioning' })).rejects.toThrow(
      'No active base artifact',
    );

    expect(rescueAtFailure).toBe(discoveryLayerId);
    expect(rescueAtRepublish).toBeNull();
    const reverted = await prisma.deployment.findUniqueOrThrow({ where: { id: deployment.id } });
    expect(reverted.rescueLayerId).toBeNull();
    expect(reverted.endDate).toBeNull();
  });

  it('keeps PROVISIONING once the saga is enqueued', async () => {
    provisionDevice.mockResolvedValueOnce(undefined);

    await dispatcher.dispatch(params());

    expect(await lifecycleStatus()).toBe(ServerLifecycleStatus.PROVISIONING);
  });

  it('leaves the status to a lifecycle job that started after this one', async () => {
    provisionDevice.mockImplementationOnce(async () => {
      await prisma.device.update({ where: { id: deviceId }, data: { lastJobId: randomUUID() } });
      throw new BadRequestException('enqueue failed');
    });

    await expect(dispatcher.dispatch(params())).rejects.toThrow('enqueue failed');

    expect(await lifecycleStatus()).toBe(ServerLifecycleStatus.PROVISIONING);
  });
});
