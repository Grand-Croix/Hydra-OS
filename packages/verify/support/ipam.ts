import { isRecord } from '@repo/utils';
import type { App, Screen } from 'e2e';
import { expect, secrets } from 'e2e';
import { randomInt, randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, requestFailed } from './auth.js';
import { parseResponse } from './organizations.js';
import {
  addTeammate,
  createTeam,
  signInToApp,
  systemRole,
  type SystemRoleSlug,
  type Team,
  type Teammate,
} from './team.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';

const IdBody = z.object({ id: z.string() });

export interface IpamLab extends Team {
  api: AuthApi;
  zone: { id: string; name: string };
  name(label: string): string;
  teammate(role: SystemRoleSlug): Promise<Teammate>;
}

export async function withIpamLab(run: (lab: IpamLab) => Promise<void>): Promise<void> {
  const team = await createTeam('ipam');
  const token = `${Date.now().toString(36)}${randomInt(36 ** 4).toString(36)}`;
  const zone = { id: randomUUID(), name: `verify-zone-${token}` };
  await sql(async (client) => {
    await client.query(`UPDATE "Organization" SET "tenantType" = 'SupplyCustomer' WHERE id = $1`, [
      team.organization.id,
    ]);
    await client.query(`INSERT INTO "Zone" (id, name, "organizationId", "updatedAt") VALUES ($1, $2, $3, NOW())`, [
      zone.id,
      zone.name,
      team.organization.id,
    ]);
  });
  const lab: IpamLab = {
    ...team,
    api: team.owner.api,
    zone,
    name: (label) => `verify-${label}-${token}`,
    teammate: async (role) => addTeammate(team, (await systemRole(team.owner.api, role)).id),
  };
  try {
    await run(lab);
  } finally {
    await removeLab(team.organization.id, zone.id, `verify-%-${token}`);
  }
}

export async function signInToLab(app: App, screen: Screen, email: string): Promise<void> {
  await signInToApp(app, screen, email, secrets.get('test-password'));
}

export async function create(api: AuthApi, path: string, body: Record<string, unknown>): Promise<string> {
  return parseResponse(await api.request('POST', `/api/v1${path}`, body), 201, IdBody, `creating ${path}`).id;
}

export async function remove(api: AuthApi, path: string): Promise<void> {
  const response = await api.request('DELETE', `/api/v1${path}`, {});
  if (response.status !== 200 && response.status !== 204) throw requestFailed(`deleting ${path}`, response);
}

export async function idOf(api: AuthApi, path: string, field: string, value: unknown): Promise<string> {
  const response = await api.request('GET', `/api/v1${path}?pageSize=100`);
  const rows = parseResponse(response, 200, z.object({ data: z.array(z.record(z.string(), z.unknown())) }), path).data;
  const id = rows.find((row) => row[field] === value)?.id;
  if (typeof id !== 'string') throw new Error(`no ${path} row with ${field} ${String(value)}`);
  return id;
}

export async function read(api: AuthApi, path: string): Promise<Record<string, unknown>> {
  const response = await api.request('GET', `/api/v1${path}`);
  return parseResponse(response, 200, z.record(z.string(), z.unknown()), `reading ${path}`);
}

export async function rejection(
  api: AuthApi,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; message: string }> {
  const response = await api.request(method, `/api/v1${path}`, body);
  const message = isRecord(response.body) && typeof response.body.message === 'string' ? response.body.message : '';
  return { status: response.status, message };
}

export function freshAsn(): number {
  return 4_200_000_000 + randomInt(94_967_295);
}

export async function choose(screen: Screen, label: string, option: string): Promise<void> {
  await screen.getByRole('combobox', { name: label }).tap();
  await screen
    .getByRole('option', { name: new RegExp(option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })
    .first()
    .tap();
}

export async function openTab(screen: Screen, tab: string): Promise<void> {
  await screen.getByRole('tab', { name: new RegExp(`^${tab}( \\(\\d+\\))?$`) }).tap();
}

export async function expectToast(screen: Screen, text: string): Promise<void> {
  await expect(screen.getByRole('listitem').filter({ hasText: text }).first()).toBeVisible({ timeout: 30_000 });
}

export async function expectRow(screen: Screen, text: string): Promise<void> {
  await expect(screen.getByRole('main').getByRole('row').filter({ hasText: text }).first()).toBeVisible({
    timeout: 30_000,
  });
}

async function removeLab(organizationId: string, zoneId: string, namePattern: string): Promise<void> {
  await sql(async (client) => {
    await client.query('BEGIN');
    try {
      const prefixes = `SELECT id FROM "Prefix" WHERE "organizationId" = $1`;
      await client.query(`DELETE FROM "Gateway" WHERE "prefixId" IN (${prefixes})`, [organizationId]);
      await client.query(`DELETE FROM "BgpSession" WHERE "organizationId" = $1`, [organizationId]);
      await client.query(`DELETE FROM "Asn" WHERE "organizationId" = $1`, [organizationId]);
      await client.query(
        `UPDATE "Prefix" SET "gatewayIpId" = NULL, "vrrpVipId" = NULL, "parentId" = NULL, "associatedPrefixId" = NULL
         WHERE "organizationId" = $1`,
        [organizationId],
      );
      for (const table of ['IpRange', 'Prefix', 'IpAddress', 'Vlan', 'Vrf', 'Changelog']) {
        await client.query(`DELETE FROM "${table}" WHERE "organizationId" = $1`, [organizationId]);
      }
      await client.query(`DELETE FROM "VlanGroup" WHERE "zoneId" = $1 OR name LIKE $2`, [zoneId, namePattern]);
      await client.query(`DELETE FROM "IpamPrefixVlanRole" WHERE slug LIKE $1`, [namePattern]);
      await client.query(`DELETE FROM "Zone" WHERE id = $1`, [zoneId]);
      await client.query(`UPDATE "Organization" SET "tenantType" = 'DemandCustomer' WHERE id = $1`, [organizationId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    }
  });
}

export async function sql<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
