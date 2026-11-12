import type { App, Screen } from 'e2e';
import { credentials, expect } from 'e2e';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, OWNER_EMAIL, signIn } from './auth.js';
import { STORAGE_LAYOUTS } from './deployments.js';
import { expectAppShell, page, parseResponse } from './organizations.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SUPPLIER_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';
const SIM_ZONE_NAME = 'sim-zone';

export const CPU_MODEL = 'Verify EPYC 9654';
export const DISCOVERED_SERVER = '00000000-0000-0000-0000-000000000001';
export const NETWORKED_SERVER = '00000000-0000-0000-0000-000000000002';

export interface ServerSpec {
  label: string;
  lifecycle?: 'INVENTORY' | 'OFFLINE';
  listed?: boolean;
  healthy?: boolean;
  rented?: boolean;
  decommissioned?: boolean;
}

export interface SeededServer {
  id: string;
  serverId: string;
  name: string;
  interfaceId: string;
  ipv4: string;
  ipId: string;
  secondIpv4: string;
  secondIpId: string;
  mac: string;
}

const ServerBody = z.object({
  id: z.string(),
  name: z.string(),
  deletedAt: z.string().nullable(),
  ecoMode: z.boolean(),
  ipxeBuildTarget: z.string().nullable(),
  liveOs: z.string().nullable(),
  dcim: z.object({ nickname: z.string().nullable() }),
  status: z.object({ value: z.string() }),
  listing: z.object({
    isActive: z.boolean(),
    isInterruptibleOnly: z.boolean(),
    onDemandPrice: z.object({ perHour: z.object({ total: z.number().nullable() }) }),
    interruptiblePrice: z.object({ perHour: z.object({ total: z.number().nullable() }) }),
  }),
  reservationInvite: z.object({ id: z.string() }).nullable(),
});
const PrimaryIpsBody = z.object({
  primaryIp4: z.object({ id: z.string(), address: z.string() }).nullable(),
});
const SecretVersionBody = z.object({ version: z.number(), invalidatedAt: z.string().nullable() });
const LiveOsBody = z.object({ options: z.array(z.object({ slug: z.string(), name: z.string() })) });

export type ServerRecord = z.infer<typeof ServerBody>;

/** Seeds a server into the supplier org's sim zone for `run`, then removes every row it created. */
export async function withServer(spec: ServerSpec, run: (server: SeededServer) => Promise<void>): Promise<void> {
  const server = planServer(spec.label);
  try {
    await insertServer(server, spec);
    await run(server);
  } finally {
    await removeServers([server]);
  }
}

export async function signInAsOwner(app: App, screen: Screen): Promise<void> {
  const owner = credentials.user('owner');
  await signIn(app, screen, owner.username, owner.password);
  await expectAppShell(screen);
}

export async function readServer(api: AuthApi, deviceId: string): Promise<ServerRecord> {
  return parseResponse(await api.request('GET', `/api/v1/servers/${deviceId}`), 200, ServerBody, 'reading a server');
}

export async function listServers(api: AuthApi, query: string): Promise<string[]> {
  const response = await api.request('GET', `/api/v1/servers?pageSize=100&${query}`);
  return parseResponse(response, 200, page(ServerBody), 'listing servers').data.map((server) => server.id);
}

export async function primaryIpv4(api: AuthApi, deviceId: string): Promise<string | null> {
  const response = await api.request('GET', `/api/v1/dcim/devices/${deviceId}/primary-ips`);
  return parseResponse(response, 200, PrimaryIpsBody, 'reading the primary ips').primaryIp4?.address ?? null;
}

export async function secretVersions(api: AuthApi, deviceId: string): Promise<z.infer<typeof SecretVersionBody>[]> {
  const response = await api.request('GET', `/api/v1/devices/${deviceId}/secrets/versions`);
  return parseResponse(response, 200, z.array(SecretVersionBody), 'listing secret versions');
}

export async function liveOsOptions(api: AuthApi): Promise<{ slug: string; name: string }[]> {
  const zone = await zoneId();
  const response = await api.request('GET', `/api/v1/zones/${zone}/live-os`);
  return parseResponse(response, 200, LiveOsBody, 'listing the zone live os choices').options;
}

export async function inviteCustomer(
  api: AuthApi,
  deviceId: string,
  inviteeEmail: string,
): Promise<{ status: number; body: unknown }> {
  return api.request('POST', `/api/v1/servers/${deviceId}/reservation-invites`, {
    inviterEmail: OWNER_EMAIL,
    inviteeEmail,
    organizationId: SUPPLIER_ORGANIZATION_ID,
    contractType: 'RESERVED_ROLLING',
    price: 16_800,
    billingFrequency: 'WEEKLY',
    dateExpires: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    deviceIds: [deviceId],
  });
}

export async function moveInvite(
  api: AuthApi,
  inviteId: string,
  deviceIds: string[],
): Promise<{ status: number; body: unknown }> {
  return api.request('PATCH', `/api/v1/reservation-invites/${inviteId}`, {
    contractType: 'RESERVED_ROLLING',
    price: 16_800,
    billingFrequency: 'WEEKLY',
    dateExpires: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    deviceIds,
  });
}

export async function decommissionStatus(api: AuthApi, deviceId: string): Promise<number> {
  return (await api.request('PATCH', `/api/v1/servers/${deviceId}/decommission`, {})).status;
}

export async function expectServerRow(screen: Screen, server: SeededServer): Promise<void> {
  await screen.getByLabel('Search servers').fill(server.name);
  await expect(screen.getByRole('row').filter({ hasText: server.name })).toBeVisible({ timeout: 30_000 });
}

export async function openServerTab(app: App, screen: Screen, deviceId: string, segment: string): Promise<void> {
  await app.open(segment ? `/dcim/servers/${deviceId}/${segment}` : `/dcim/servers/${deviceId}`);
  await expect(screen.getByRole('tab', 'Overview')).toBeVisible({ timeout: 60_000 });
}

function planServer(label: string): SeededServer {
  const id = randomUUID();
  return {
    id,
    serverId: randomUUID(),
    name: `verify-${label.toLowerCase()}-${id.slice(0, 8)}`,
    interfaceId: randomUUID(),
    ipv4: randomIpv4(),
    ipId: randomUUID(),
    secondIpv4: randomIpv4(),
    secondIpId: randomUUID(),
    mac: `02:${id.replaceAll('-', '').slice(0, 10).match(/../g)?.join(':') ?? '00:00:00:00:00'}`,
  };
}

function randomIpv4(): string {
  return `198.19.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 254) + 1}`;
}

async function simZoneId(client: pg.Client): Promise<string> {
  const result = await client.query<{ id: string }>(`SELECT id FROM "Zone" WHERE name = $1 AND "deletedAt" IS NULL`, [
    SIM_ZONE_NAME,
  ]);
  const id = result.rows[0]?.id;
  if (!id) throw new Error(`no ${SIM_ZONE_NAME} zone to seed servers into`);
  return id;
}

async function zoneId(): Promise<string> {
  const client = await connect();
  try {
    return await simZoneId(client);
  } finally {
    await client.end();
  }
}

async function insertServer(server: SeededServer, spec: ServerSpec): Promise<void> {
  const client = await connect();
  try {
    const zone = await simZoneId(client);
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO "Device" (id, name, status, role, "zoneId", "supplierId", architecture, "deletedAt", "updatedAt")
       VALUES ($1, $2, $3, 'Server', $4, $5, 'x86_64', $6, NOW())`,
      [
        server.id,
        server.name,
        spec.decommissioned ? 'MAINTENANCE' : 'ACTIVE',
        zone,
        SUPPLIER_ORGANIZATION_ID,
        spec.decommissioned ? new Date() : null,
      ],
    );
    await client.query(
      `INSERT INTO "Interface" (id, name, type, enabled, "macAddress", "mgmtOnly", "deviceId", "updatedAt")
       VALUES ($1, 'eth0', 'ETHERNET_25G', true, $2, false, $3, NOW())`,
      [server.interfaceId, server.mac, server.id],
    );
    for (const [ipId, address] of [
      [server.ipId, server.ipv4],
      [server.secondIpId, server.secondIpv4],
    ]) {
      await client.query(
        `INSERT INTO "IpAddress" (id, address, status, "organizationId", "assignedObjectType", "assignedObjectId", "interfaceId", "updatedAt")
         VALUES ($1, $2::inet, 'ACTIVE', $3, 'Interface', $4, $4, NOW())`,
        [ipId, `${address}/32`, SUPPLIER_ORGANIZATION_ID, server.interfaceId],
      );
    }
    await client.query(`UPDATE "Device" SET "primaryIp4Id" = $2 WHERE id = $1`, [server.id, server.ipId]);
    await client.query(
      `INSERT INTO "Cpu" (id, "socketIndex", model, architecture, "coreCount", "threadCount", "deviceId", "updatedAt")
       VALUES ($1, 0, $2, 'x86_64', 32, 64, $3, NOW())`,
      [randomUUID(), CPU_MODEL, server.id],
    );
    await client.query(
      `INSERT INTO "MemoryConfig" (id, "totalSizeMb", "populatedDimms", "totalSlots", "deviceId", "updatedAt")
       VALUES ($1, 131072, 8, 16, $2, NOW())`,
      [randomUUID(), server.id],
    );
    await client.query(
      `INSERT INTO "StorageDrive" (id, name, type, wwn, serial, "sizeBytes", "deviceId", "updatedAt")
       VALUES ($1, 'sda', 'SSD', '0x5005251600000001', 'VERIFY0000000001', 42949672960, $2, NOW())`,
      [randomUUID(), server.id],
    );
    await client.query(
      `INSERT INTO "Server" (id, "deviceId", "lifecycleStatus", "powerStatus", "storageLayouts", "isListed",
         "hourlyPrice", "floorHourlyPrice", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, 'Off', $4::jsonb, $5, 250, 125, NOW(), NOW())`,
      [
        server.serverId,
        server.id,
        spec.decommissioned ? 'OFFLINE' : (spec.lifecycle ?? 'OFFLINE'),
        JSON.stringify(STORAGE_LAYOUTS),
        spec.listed ?? false,
      ],
    );
    if (spec.healthy !== undefined) {
      await client.query(
        `INSERT INTO "DeviceTestRun" (id, "deviceId", type, status, "startTime", "endTime", "durationSeconds",
           "testPassed", data, "createdAt", "updatedAt")
         VALUES ($1, $2, 'GpuBurnIn', 'Completed', NOW(), NOW(), 60, $3, '{}'::jsonb, NOW(), NOW())`,
        [randomUUID(), server.id, spec.healthy],
      );
    }
    if (spec.rented) {
      await client.query(
        `INSERT INTO "Deployment" (id, nickname, "startDate", type, "serverId", "deployerId", "customerId", "createdAt", "updatedAt")
         VALUES ($1, 'verify-rental', NOW(), 'SELF_SERVICE', $2,
           (SELECT id FROM "User" WHERE email = $3), '00000000-0000-0000-0000-000000000001', NOW(), NOW())`,
        [randomUUID(), server.serverId, OWNER_EMAIL],
      );
    }
    await client.query('COMMIT');
  } catch (failure) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw failure;
  } finally {
    await client.end();
  }
}

// One transaction so a partial cleanup surfaces instead of silently leaving rows behind.
async function removeServers(servers: SeededServer[]): Promise<void> {
  if (servers.length === 0) return;
  const deviceIds = servers.map((server) => server.id);
  const serverIds = servers.map((server) => server.serverId);
  const client = await connect();
  try {
    await client.query('BEGIN');
    const invites = await client.query<{ id: string }>(
      `DELETE FROM "ServersInReservationInvite" WHERE "serverId" = ANY($1) RETURNING "reservationInviteId" AS id`,
      [serverIds],
    );
    await client.query(`DELETE FROM "ReservationInvite" WHERE id = ANY($1)`, [invites.rows.map((row) => row.id)]);
    await client.query(`DELETE FROM "Deployment" WHERE "serverId" = ANY($1)`, [serverIds]);
    await client.query(`DELETE FROM "DeviceTestRun" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "LifecycleJob" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "Job" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "DeviceSecretAuditEvent" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`UPDATE "Device" SET "primaryIp4Id" = NULL WHERE id = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "IpAddress" WHERE "assignedObjectId" = ANY($1)`, [
      servers.map((server) => server.interfaceId),
    ]);
    await client.query(`DELETE FROM "Interface" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "Device" WHERE id = ANY($1)`, [deviceIds]);
    await client.query('COMMIT');
  } catch (cleanupFailure) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw cleanupFailure;
  } finally {
    await client.end();
  }
}

async function connect(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}
