import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, createUser, requestFailed, type TestUser } from './auth.js';
import { ownerApi, page, parseResponse, setActiveOrganization } from './organizations.js';
import { findMember, freshRoleName, inviteMember, systemRole, type SystemRoleSlug } from './team.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SUPPLIER_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';
const SIM_ZONE_NAME = 'sim-zone';

const ManufacturerBody = z.object({ id: z.string(), name: z.string(), deviceModelCount: z.number() });
const DeviceModelBody = z.object({
  id: z.string(),
  manufacturer: z.object({ id: z.string(), name: z.string() }),
  model: z.string(),
});
const TagBody = z.object({ id: z.string(), name: z.string(), slug: z.string(), organizationId: z.string().nullable() });
const ObjectTagsBody = z.object({ assigned: z.array(z.object({ name: z.string() })) });
const PrefixBody = z.object({ id: z.string(), prefix: z.string() });

export type Manufacturer = z.infer<typeof ManufacturerBody>;
export type DeviceModel = z.infer<typeof DeviceModelBody>;
export type Tag = z.infer<typeof TagBody>;
export type Prefix = z.infer<typeof PrefixBody>;

export interface SupplierTeammate {
  user: TestUser;
  api: AuthApi;
}

export interface SeededServer {
  id: string;
  name: string;
}

/** Catalog rows are global and tags live in the shared supplier org, so every fixture is named fresh and removed by name. */
export class HardwareFixtures {
  private readonly names = new Set<string>();
  private readonly deviceIds: string[] = [];

  name(label: string): string {
    const name = freshRoleName(label);
    this.names.add(name);
    return name;
  }

  async seedServer(deviceModelId: string | null = null): Promise<SeededServer> {
    const server = { id: randomUUID(), name: `verify-${randomUUID().slice(0, 8)}` };
    this.deviceIds.push(server.id);
    await query(
      `INSERT INTO "Device" (id, name, status, role, "zoneId", "supplierId", architecture, "deviceModelId", "updatedAt")
       VALUES ($1, $2, 'ACTIVE', 'Server', (SELECT id FROM "Zone" WHERE name = $3 AND "deletedAt" IS NULL), $4, 'x86_64', $5, NOW())`,
      [server.id, server.name, SIM_ZONE_NAME, SUPPLIER_ORGANIZATION_ID, deviceModelId],
    );
    await query(
      `INSERT INTO "Server" (id, "deviceId", "lifecycleStatus", "powerStatus", "createdAt", "updatedAt")
       VALUES ($1, $2, 'INVENTORY', 'Off', NOW(), NOW())`,
      [randomUUID(), server.id],
    );
    return server;
  }

  async seedGlobalTag(label: string): Promise<Tag> {
    const name = this.name(label);
    const tag = { id: randomUUID(), name, slug: name.toLowerCase().replace(/\s+/g, '-'), organizationId: null };
    await query(`INSERT INTO "Tag" (id, name, slug, "organizationId", "updatedAt") VALUES ($1, $2, $3, NULL, NOW())`, [
      tag.id,
      tag.name,
      tag.slug,
    ]);
    return tag;
  }

  async remove(): Promise<void> {
    const names = [...this.names].map((name) => name.toLowerCase());
    const client = new pg.Client({ connectionString: DATABASE_URL });
    await client.connect();
    try {
      await client.query('BEGIN');
      await client.query(`DELETE FROM "Device" WHERE id = ANY($1)`, [this.deviceIds]);
      await client.query(`DELETE FROM "Tag" WHERE lower(name) = ANY($1)`, [names]);
      await client.query(
        `DELETE FROM "DeviceModel" WHERE lower(model) = ANY($1)
           OR "manufacturerId" IN (SELECT id FROM "Manufacturer" WHERE lower(name) = ANY($1))`,
        [names],
      );
      await client.query(`DELETE FROM "Manufacturer" WHERE lower(name) = ANY($1)`, [names]);
      await client.query('COMMIT');
    } catch (cleanupFailure) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw cleanupFailure;
    } finally {
      await client.end();
    }
  }
}

export async function withHardware(run: (fixtures: HardwareFixtures) => Promise<void>): Promise<void> {
  const fixtures = new HardwareFixtures();
  await runThenClean(
    () => run(fixtures),
    () => fixtures.remove(),
  );
}

/** A fresh user who joins the seeded supplier org with a system role, and leaves it afterwards. */
export async function withSupplierTeammate(
  role: SystemRoleSlug,
  run: (teammate: SupplierTeammate) => Promise<void>,
): Promise<void> {
  const owner = await ownerApi();
  const teammate = await createUser();
  const invitationId = await inviteMember(owner, teammate.user.email, (await systemRole(owner, role)).id);
  const accepted = await teammate.api.request('POST', `/api/v1/users/invitations/${invitationId}/accept`, {});
  if (accepted.status !== 200) throw requestFailed('accepting the supplier invitation', accepted);
  const leave = async (): Promise<void> => {
    const membership = await findMember(owner, teammate.user.email);
    const removed = await owner.request('DELETE', `/api/v1/organizations/memberships/${membership.id}`);
    if (removed.status !== 200) throw requestFailed('removing the supplier membership', removed);
  };
  await runThenClean(async () => {
    await setActiveOrganization(teammate.api, SUPPLIER_ORGANIZATION_ID);
    await run(teammate);
  }, leave);
}

export async function createManufacturer(api: AuthApi, name: string): Promise<Manufacturer> {
  const response = await api.request('POST', '/api/v1/manufacturers', { name });
  return parseResponse(response, 201, ManufacturerBody, 'creating a manufacturer');
}

export async function manufacturersNamed(api: AuthApi, name: string): Promise<Manufacturer[]> {
  const response = await api.request('GET', `/api/v1/manufacturers?pageSize=100&search=${encodeURIComponent(name)}`);
  const listed = parseResponse(response, 200, page(ManufacturerBody), 'listing manufacturers').data;
  return listed.filter((manufacturer) => manufacturer.name.toLowerCase() === name.toLowerCase());
}

export async function createDeviceModel(api: AuthApi, manufacturerId: string, model: string): Promise<DeviceModel> {
  const response = await api.request('POST', '/api/v1/device-models', { manufacturerId, model });
  return parseResponse(response, 201, DeviceModelBody, 'creating a device model');
}

export async function deviceModelsOf(api: AuthApi, manufacturerId: string): Promise<DeviceModel[]> {
  const response = await api.request('GET', `/api/v1/device-models?pageSize=100&manufacturerId=${manufacturerId}`);
  return parseResponse(response, 200, page(DeviceModelBody), 'listing device models').data;
}

export async function createTag(api: AuthApi, name: string): Promise<Tag> {
  const response = await api.request('POST', '/api/v1/tags', { name });
  return parseResponse(response, 201, TagBody, 'creating a tag');
}

export async function tagsNamed(api: AuthApi, name: string): Promise<Tag[]> {
  const response = await api.request('GET', `/api/v1/tags?pageSize=100&search=${encodeURIComponent(name)}`);
  return parseResponse(response, 200, page(TagBody), 'listing tags').data.filter((tag) => tag.name === name);
}

export async function assignTag(api: AuthApi, tagId: string, objectType: string, objectId: string): Promise<void> {
  const response = await api.request('POST', `/api/v1/tags/${tagId}/assignments`, { objectType, objectId });
  if (response.status !== 201) throw requestFailed('assigning a tag', response);
}

export async function objectTagNames(api: AuthApi, objectType: string, objectId: string): Promise<string[]> {
  const response = await api.request('GET', `/api/v1/tags/objects/${objectType}/${objectId}`);
  return parseResponse(response, 200, ObjectTagsBody, 'reading object tags').assigned.map((tag) => tag.name);
}

export async function supplierPrefixes(api: AuthApi): Promise<Prefix[]> {
  const response = await api.request('GET', '/api/v1/ipam/prefixes?pageSize=100');
  return parseResponse(response, 200, page(PrefixBody), 'listing prefixes').data;
}

async function runThenClean(run: () => Promise<void>, cleanup: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (testFailure) {
    try {
      await cleanup();
    } catch (cleanupFailure) {
      throw new AggregateError([testFailure, cleanupFailure], 'the test failed and the cleanup failed too');
    }
    throw testFailure;
  }
  await cleanup();
}

async function query(text: string, values: unknown[]): Promise<void> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query(text, values);
  } finally {
    await client.end();
  }
}
