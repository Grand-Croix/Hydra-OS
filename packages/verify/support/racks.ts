import type { App, Locator, Screen } from 'e2e';
import { expect } from 'e2e';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import type { AuthApi } from './auth.js';
import { ownerApi, page, parseResponse } from './organizations.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SUPPLIER_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';

export const SIM_ZONE = 'sim-zone';
export const SEEDED_RACK = 'SIM-R1';
export const SEEDED_RACK_ROLES = ['Compute', 'Network', 'Power', 'Mixed'];

const SummaryBody = z.object({ id: z.string(), name: z.string() });
const RackBody = z.object({
  id: z.string(),
  name: z.string(),
  facilityId: z.string().nullable(),
  heightU: z.number(),
  roleId: z.string().nullable(),
  deviceCount: z.number(),
});
const RackRoleBody = z.object({ id: z.string(), name: z.string(), slug: z.string() });
const AssignmentBody = z.object({ id: z.string(), position: z.number().nullable() });

export type Rack = z.infer<typeof RackBody>;
export type RackRole = z.infer<typeof RackRoleBody>;

export interface LabDevice {
  id: string;
  name: string;
}

export interface RackLab {
  owner: AuthApi;
  zoneId: string;
  devices: LabDevice[];
  name(label: string): string;
  createRack(label: string, input?: { heightU?: number; facilityId?: string; roleId?: string }): Promise<Rack>;
  createRole(label: string): Promise<RackRole>;
}

// Every rack, device and role a lab makes carries its prefix, so cleanup also catches records made in the UI.
export async function withRackLab(
  run: (lab: RackLab) => Promise<void>,
  options: { devices?: number } = {},
): Promise<void> {
  const owner = await ownerApi();
  const zoneId = await zoneIdByName(owner, SIM_ZONE);
  const prefix = `verify-rack-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const name = (label: string): string => `${prefix}-${label}`;
  const devices = Array.from({ length: options.devices ?? 0 }, (_, index) => ({
    id: randomUUID(),
    name: name(`device-${index + 1}`),
  }));
  let failure: unknown = null;
  try {
    await insertDevices(devices, zoneId);
    await run({
      owner,
      zoneId,
      devices,
      name,
      createRack: (label, input = {}) => createRack(owner, { name: name(label), zoneId, ...input }),
      createRole: (label) => createRackRole(owner, name(label)),
    });
  } catch (error) {
    failure = error;
  }
  try {
    await removeLab(prefix);
  } catch (cleanupFailure) {
    if (failure === null) throw cleanupFailure;
    throw new AggregateError([failure, cleanupFailure], 'the test failed and the rack cleanup failed too');
  }
  if (failure !== null) throw failure;
}

export async function createRack(
  api: AuthApi,
  input: { name: string; zoneId: string; heightU?: number; facilityId?: string; roleId?: string },
): Promise<Rack> {
  return parseResponse(await api.request('POST', '/api/v1/dcim/racks', input), 201, RackBody, 'creating a rack');
}

export async function readRack(api: AuthApi, id: string): Promise<Rack> {
  return parseResponse(await api.request('GET', `/api/v1/dcim/racks/${id}`), 200, RackBody, 'reading a rack');
}

export async function racksNamed(api: AuthApi, search: string): Promise<Rack[]> {
  const response = await api.request('GET', `/api/v1/dcim/racks?pageSize=100&search=${encodeURIComponent(search)}`);
  return parseResponse(response, 200, page(RackBody), 'listing racks').data;
}

export async function placeDevice(api: AuthApi, rackId: string, deviceId: string, position: number): Promise<string> {
  const response = await api.request('POST', '/api/v1/dcim/rack-assignments', {
    rackId,
    deviceId,
    position,
    face: 'FRONT',
    heightU: 1,
  });
  return parseResponse(response, 201, AssignmentBody, 'racking a device').id;
}

export async function decommissionDevice(deviceId: string): Promise<void> {
  await inTransaction(async (client) => {
    await client.query(`UPDATE "Device" SET "deletedAt" = NOW() WHERE id = $1`, [deviceId]);
  });
}

async function createRackRole(api: AuthApi, name: string): Promise<RackRole> {
  const response = await api.request('POST', '/api/v1/dcim/rack-roles', { name, slug: name });
  return parseResponse(response, 201, RackRoleBody, 'creating a rack role');
}

export async function rackRoles(api: AuthApi): Promise<RackRole[]> {
  const response = await api.request('GET', '/api/v1/dcim/rack-roles?pageSize=100');
  return parseResponse(response, 200, page(RackRoleBody), 'listing rack roles').data;
}

export async function rackRoleNames(api: AuthApi): Promise<string[]> {
  return (await rackRoles(api)).map((role) => role.name);
}

export async function statusOf(api: AuthApi, method: string, path: string, body?: unknown): Promise<number> {
  return (await api.request(method, path, body)).status;
}

export async function openRack(app: App, screen: Screen, rack: { id: string; name: string }, tab = ''): Promise<void> {
  await app.open(`/dcim/racks/${rack.id}${tab ? `/${tab}` : ''}`);
  await expect(screen.getByRole('heading', { name: rack.name })).toBeVisible({ timeout: 30_000 });
}

export async function pickOption(
  screen: Screen,
  label: string,
  searchPlaceholder: string,
  option: string,
): Promise<void> {
  await screen.getByRole('combobox', { name: label }).tap();
  await screen.getByPlaceholder(searchPlaceholder).fill(option);
  await screen.getByRole('option', { name: option }).tap();
}

export function frontElevationChip(screen: Screen, deviceName: string): Locator {
  return screen.getByRole('figure', { name: 'Front' }).getByText(deviceName, { exact: true });
}

export function toast(screen: Screen, text: string | RegExp): Locator {
  return screen.getByText(text).first();
}

async function zoneIdByName(api: AuthApi, name: string): Promise<string> {
  const zones = parseResponse(await api.request('GET', '/api/v1/zones?pageSize=100'), 200, page(SummaryBody), 'zones');
  const zone = zones.data.find((candidate) => candidate.name === name);
  if (!zone) throw new Error(`the seeded supplier has no ${name} zone`);
  return zone.id;
}

async function insertDevices(devices: LabDevice[], zoneId: string): Promise<void> {
  if (devices.length === 0) return;
  await inTransaction(async (client) => {
    for (const device of devices) {
      await client.query(
        `INSERT INTO "Device" (id, name, status, "zoneId", "supplierId", "updatedAt")
         VALUES ($1, $2, 'ACTIVE', $3, $4, NOW())`,
        [device.id, device.name, zoneId, SUPPLIER_ORGANIZATION_ID],
      );
    }
  });
}

async function removeLab(prefix: string): Promise<void> {
  const pattern = `${prefix}-%`;
  await inTransaction(async (client) => {
    await client.query(
      `DELETE FROM "DeviceRackAssignment"
       WHERE "rackId" IN (SELECT id FROM "Rack" WHERE name LIKE $1)
          OR "deviceId" IN (SELECT id FROM "Device" WHERE name LIKE $1)`,
      [pattern],
    );
    await client.query(`DELETE FROM "Rack" WHERE name LIKE $1`, [pattern]);
    await client.query(`DELETE FROM "DcimRackRole" WHERE name LIKE $1`, [pattern]);
    await client.query(`DELETE FROM "Device" WHERE name LIKE $1`, [pattern]);
  });
}

async function inTransaction(run: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await run(client);
    await client.query('COMMIT');
  } catch (failure) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw failure;
  } finally {
    await client.end();
  }
}
