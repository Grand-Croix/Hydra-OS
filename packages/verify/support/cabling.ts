import { CABLE_PORT_SLUGS, type CablePortType, sentenceCase } from '@repo/utils';
import type { Locator, Screen } from 'e2e';
import { expect } from 'e2e';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, createUser } from './auth.js';
import { createOrganization, type Organization, page, parseResponse, setActiveOrganization } from './organizations.js';
import { addTeammate, systemRole, type SystemRoleSlug, type Team, type Teammate } from './team.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SEEDED_PROVIDER_SLUG = 'sim-transit';
const SEEDED_CIRCUIT_TYPE_SLUG = 'internet-transit';

export const PORT_KINDS = {
  interface: { path: '/api/v1/dcim/interfaces', page: '/dcim/interfaces', type: 'INTERFACE', title: 'Interfaces' },
  consolePort: {
    path: '/api/v1/dcim/console-ports',
    page: '/dcim/console-ports',
    type: 'CONSOLE_PORT',
    title: 'Console Ports',
  },
  consoleServerPort: {
    path: '/api/v1/dcim/console-server-ports',
    page: '/dcim/console-server-ports',
    type: 'CONSOLE_SERVER_PORT',
    title: 'Console Server Ports',
  },
  powerPort: { path: '/api/v1/dcim/power-ports', page: '/dcim/power-ports', type: 'POWER_PORT', title: 'Power Ports' },
  powerOutlet: {
    path: '/api/v1/dcim/power-outlets',
    page: '/dcim/power-outlets',
    type: 'POWER_OUTLET',
    title: 'Power Outlets',
  },
  frontPort: { path: '/api/v1/dcim/front-ports', page: '/dcim/front-ports', type: 'FRONT_PORT', title: 'Front Ports' },
  rearPort: { path: '/api/v1/dcim/rear-ports', page: '/dcim/rear-ports', type: 'REAR_PORT', title: 'Rear Ports' },
} as const;

export type PortKind = keyof typeof PORT_KINDS;
export const PORT_KIND_NAMES: readonly PortKind[] = [
  'interface',
  'consolePort',
  'consoleServerPort',
  'powerPort',
  'powerOutlet',
  'frontPort',
  'rearPort',
];

const DEVICE_ROLES = {
  switchA: { role: 'Switch', child: 'Switch' },
  switchB: { role: 'Switch', child: 'Switch' },
  pdu: { role: 'PDU', child: 'Pdu' },
  panelA: { role: 'PatchPanel', child: 'PatchPanel' },
  panelB: { role: 'PatchPanel', child: 'PatchPanel' },
} as const;

type DeviceKey = keyof typeof DEVICE_ROLES;
const DEVICE_KEYS: readonly DeviceKey[] = ['switchA', 'switchB', 'pdu', 'panelA', 'panelB'];

const NamedBody = z.object({ id: z.string(), name: z.string() });
const CableEndSchema = z.object({
  device: z.object({ id: z.string(), name: z.string() }).nullable(),
  circuit: z.object({ id: z.string(), cid: z.string(), termSide: z.string() }).nullable(),
  port: z.object({ id: z.string(), name: z.string(), type: z.string() }),
});
const CableSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  status: z.string(),
  typeMismatch: z.boolean(),
  aTermination: CableEndSchema.nullable(),
  bTermination: CableEndSchema.nullable(),
});
const TraceSchema = z.object({
  complete: z.boolean(),
  segments: z.array(
    z.object({ near: CableEndSchema, cable: z.object({ id: z.string() }), far: CableEndSchema.nullable() }),
  ),
});
const CircuitSchema = z.object({ id: z.string(), cid: z.string() });

export type Cable = z.infer<typeof CableSchema>;
type Trace = z.infer<typeof TraceSchema>;

export interface Device {
  id: string;
  name: string;
}

export interface Port {
  id: string;
  name: string;
  type: CablePortType;
}

interface Circuit {
  id: string;
  cid: string;
  a: Port;
  z: Port;
}

export interface CablingLab extends Team {
  devices: Record<DeviceKey, Device>;
}

export async function withCablingLab(run: (lab: CablingLab) => Promise<void>): Promise<void> {
  const owner = await createUser();
  const organization = await createOrganization(owner.api, 'cabling');
  await makeSupplier(organization);
  await setActiveOrganization(owner.api, organization.id);
  const suffix = randomUUID().slice(0, 6);
  const device = (key: DeviceKey): Device => ({ id: randomUUID(), name: `verify-${key}-${suffix}` });
  const devices: Record<DeviceKey, Device> = {
    switchA: device('switchA'),
    switchB: device('switchB'),
    pdu: device('pdu'),
    panelA: device('panelA'),
    panelB: device('panelB'),
  };
  try {
    await insertDevices(organization, devices);
    await run({ owner, organization, devices });
  } catch (testFailure) {
    try {
      await removeLab(organization, Object.values(devices));
    } catch (cleanupFailure) {
      throw new AggregateError([testFailure, cleanupFailure], 'the test failed and the lab cleanup failed too');
    }
    throw testFailure;
  }
  await removeLab(organization, Object.values(devices));
}

export async function joinLab(lab: CablingLab, role: SystemRoleSlug): Promise<Teammate> {
  return addTeammate(lab, (await systemRole(lab.owner.api, role)).id);
}

export function freshName(label: string): string {
  return `${label}-${Math.random().toString(36).slice(2, 7)}`;
}

export async function createPort(
  api: AuthApi,
  kind: PortKind,
  device: Device,
  body: Record<string, unknown> = {},
): Promise<Port> {
  const response = await api.request('POST', PORT_KINDS[kind].path, {
    name: freshName(kind === 'interface' ? 'eth' : kind),
    ...defaultsFor(kind),
    ...body,
    deviceId: device.id,
  });
  const port = parseResponse(response, 201, NamedBody, `creating a ${kind}`);
  return { ...port, type: PORT_KINDS[kind].type };
}

export async function createPatchPair(api: AuthApi, panel: Device): Promise<{ front: Port; rear: Port }> {
  const rear = await createPort(api, 'rearPort', panel);
  const front = await createPort(api, 'frontPort', panel, { rearPortId: rear.id });
  return { front, rear };
}

export function portPath(port: Port): string {
  const kind = Object.values(PORT_KINDS).find((candidate) => candidate.type === port.type);
  if (!kind) throw new Error(`${port.type} has no port path`);
  return `${kind.path}/${port.id}`;
}

export function portPage(port: Port): string {
  const kind = Object.values(PORT_KINDS).find((candidate) => candidate.type === port.type);
  if (!kind) throw new Error(`${port.type} has no port page`);
  return `${kind.page}/${port.id}`;
}

export async function readPort(api: AuthApi, port: Port): Promise<Record<string, unknown>> {
  const response = await api.request('GET', portPath(port));
  return parseResponse(response, 200, z.record(z.string(), z.unknown()), `reading ${port.name}`);
}

export async function listedPortIds(api: AuthApi, kind: PortKind, device: Device): Promise<string[]> {
  const response = await api.request('GET', `${PORT_KINDS[kind].path}?deviceId=${device.id}&pageSize=100`);
  return parseResponse(response, 200, page(NamedBody), `listing ${kind}`).data.map((port) => port.id);
}

export function cableBody(a: Port, b: Port, body: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    label: freshName('verify-cable'),
    ...body,
    aTermination: { type: a.type, id: a.id },
    bTermination: { type: b.type, id: b.id },
  };
}

export async function createCable(api: AuthApi, a: Port, b: Port): Promise<Cable & { label: string }> {
  const label = freshName('verify-cable');
  const response = await api.request('POST', '/api/v1/dcim/cables', cableBody(a, b, { label }));
  return { ...parseResponse(response, 201, CableSchema, `cabling ${a.name} to ${b.name}`), label };
}

export async function readCable(api: AuthApi, id: string): Promise<Cable> {
  return parseResponse(await api.request('GET', `/api/v1/dcim/cables/${id}`), 200, CableSchema, 'reading a cable');
}

export async function cablesNamed(api: AuthApi, label: string): Promise<Cable[]> {
  const response = await api.request('GET', `/api/v1/dcim/cables?search=${encodeURIComponent(label)}&pageSize=100`);
  return parseResponse(response, 200, page(CableSchema), 'searching cables').data.filter(
    (cable) => cable.label === label,
  );
}

export async function trace(api: AuthApi, port: Port): Promise<Trace> {
  const response = await api.request('GET', `/api/v1/dcim/cable-trace/${CABLE_PORT_SLUGS[port.type]}/${port.id}`);
  return parseResponse(response, 200, TraceSchema, `tracing ${port.name}`);
}

export function tracePage(port: Port): string {
  return `/dcim/connections/trace/${CABLE_PORT_SLUGS[port.type]}/${port.id}`;
}

export function hopNames(path: Trace): string[] {
  return path.segments.flatMap(({ near, far }) => (far ? [near.port.name, far.port.name] : [near.port.name]));
}

export async function createCircuit(api: AuthApi): Promise<Circuit> {
  const providerId = await catalogId(api, '/api/v1/circuits/providers', SEEDED_PROVIDER_SLUG);
  const circuitTypeId = await catalogId(api, '/api/v1/circuits/circuit-types', SEEDED_CIRCUIT_TYPE_SLUG);
  const circuit = parseResponse(
    await api.request('POST', '/api/v1/circuits/circuits', {
      cid: `VERIFY-${randomUUID().slice(0, 8).toUpperCase()}`,
      providerId,
      circuitTypeId,
    }),
    201,
    CircuitSchema,
    'creating a circuit',
  );
  const side = async (termSide: 'A' | 'Z'): Promise<Port> => {
    const response = await api.request('POST', `/api/v1/circuits/circuits/${circuit.id}/terminations`, { termSide });
    const { id } = parseResponse(response, 201, z.object({ id: z.string() }), `creating circuit side ${termSide}`);
    return { id, name: `Side ${termSide}`, type: 'CIRCUIT_TERMINATION' };
  };
  return { ...circuit, a: await side('A'), z: await side('Z') };
}

export async function onePortOfEach(lab: CablingLab): Promise<Record<PortKind, Port>> {
  const { api } = lab.owner;
  const { switchA, switchB, pdu, panelA } = lab.devices;
  const patch = await createPatchPair(api, panelA);
  return {
    interface: await createPort(api, 'interface', switchA),
    consolePort: await createPort(api, 'consolePort', switchA),
    consoleServerPort: await createPort(api, 'consoleServerPort', switchB),
    powerPort: await createPort(api, 'powerPort', switchA),
    powerOutlet: await createPort(api, 'powerOutlet', pdu),
    frontPort: patch.front,
    rearPort: patch.rear,
  };
}

export async function cableIds(api: AuthApi): Promise<string[]> {
  const response = await api.request('GET', '/api/v1/dcim/cables?pageSize=100');
  return parseResponse(response, 200, page(CableSchema), 'listing cables').data.map((cable) => cable.id);
}

export async function statusOf(api: AuthApi, method: string, path: string, body?: unknown): Promise<number> {
  return (await api.request(method, path, body)).status;
}

export async function interfaceNamed(api: AuthApi, deviceName: string, name: string): Promise<Port> {
  const response = await api.request('GET', `/api/v1/dcim/interfaces?search=${encodeURIComponent(name)}&pageSize=100`);
  const rows = parseResponse(
    response,
    200,
    page(NamedBody.extend({ device: z.object({ name: z.string() }) })),
    `finding ${deviceName} ${name}`,
  ).data;
  const match = rows.find((row) => row.name === name && row.device.name === deviceName);
  if (!match) throw new Error(`${deviceName} has no interface ${name}`);
  return { id: match.id, name: match.name, type: 'INTERFACE' };
}

/** Fills one cable end; `end` is 0 for the A side of the cable form (or the Connect dialog's only end) and 1 for its B side. */
export async function chooseTermination(screen: Screen, end: number, device: Device, port: Port): Promise<void> {
  await pick(screen, screen.getByRole('combobox', 'Port type').nth(end), sentenceCase(port.type));
  await pick(screen, screen.getByRole('combobox', 'Device').nth(end), device.name);
  await pick(screen, screen.getByRole('combobox', 'Port').nth(end), port.name);
}

export async function chooseDevice(screen: Screen, device: Device): Promise<void> {
  await pick(screen, screen.getByRole('combobox', 'Device'), device.name);
}

async function pick(screen: Screen, control: Locator, option: string): Promise<void> {
  await control.tap();
  await screen.getByRole('option', option, { exact: false }).tap();
  await expect(control).toContainText(option, { timeout: 10_000 });
}

export function row(screen: Screen, text: string): Locator {
  return screen.getByRole('row').filter({ hasText: text });
}

async function catalogId(api: AuthApi, path: string, slug: string): Promise<string> {
  const listed = parseResponse(
    await api.request('GET', `${path}?pageSize=100`),
    200,
    page(z.object({ id: z.string(), slug: z.string() })),
    `listing ${path}`,
  ).data;
  const match = listed.find((entry) => entry.slug === slug);
  if (!match) throw new Error(`the seeded ${slug} is missing from ${path}`);
  return match.id;
}

function defaultsFor(kind: PortKind): Record<string, unknown> {
  switch (kind) {
    case 'interface':
      return { type: 'ETHERNET_25G' };
    case 'consolePort':
    case 'consoleServerPort':
      return { type: 'RJ45' };
    case 'powerPort':
      return { type: 'IEC_C14' };
    case 'powerOutlet':
      return { type: 'IEC_C13' };
    case 'frontPort':
    case 'rearPort':
      return { type: 'LC' };
  }
}

// The API never leaves a cable one-ended, so this shapes the data the seed and imports can hold.
export async function removeCableEnd(cableId: string, side: 'A' | 'B'): Promise<void> {
  await withClient(async (client) => {
    const removed = await client.query(`DELETE FROM "CableTermination" WHERE "cableId" = $1 AND "cableSide" = $2`, [
      cableId,
      side,
    ]);
    if (removed.rowCount !== 1) throw new Error(`cable ${cableId} had no ${side} end to remove`);
  });
}

// Leaves the cable end pointing at nothing, as port deletes did before they refused cabled ports.
export async function removeInterfaceUnderCable(port: Port): Promise<void> {
  await withClient(async (client) => {
    const removed = await client.query(`DELETE FROM "Interface" WHERE id = $1`, [port.id]);
    if (removed.rowCount !== 1) throw new Error(`interface ${port.name} was not there to remove`);
  });
}

// The API creates only customer organizations on the BOSS edition, so the fixture promotes its own to a supplier.
async function makeSupplier(organization: Organization): Promise<void> {
  await withClient(async (client) => {
    await client.query(`UPDATE "Organization" SET "tenantType" = 'SupplyCustomer' WHERE id = $1`, [organization.id]);
  });
}

async function insertDevices(organization: Organization, devices: Record<DeviceKey, Device>): Promise<void> {
  await withClient(async (client) => {
    for (const key of DEVICE_KEYS) {
      const device = devices[key];
      const { role, child } = DEVICE_ROLES[key];
      await client.query(
        `INSERT INTO "Device" (id, name, status, role, "supplierId", "updatedAt")
         VALUES ($1, $2, 'ACTIVE', $3::"DeviceRole", $4, NOW())`,
        [device.id, device.name, role, organization.id],
      );
      await client.query(`INSERT INTO "${child}" (id, "deviceId", "updatedAt") VALUES ($1, $2, NOW())`, [
        randomUUID(),
        device.id,
      ]);
    }
  });
}

// One transaction so a partial cleanup surfaces instead of silently leaving rows behind.
async function removeLab(organization: Organization, devices: Device[]): Promise<void> {
  const deviceIds = devices.map((device) => device.id);
  await withClient(async (client) => {
    await client.query('BEGIN');
    try {
      const ports = await client.query(
        `SELECT id FROM "Interface" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "ConsolePort" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "ConsoleServerPort" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "PowerPort" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "PowerOutlet" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "FrontPort" WHERE "deviceId" = ANY($1)
         UNION SELECT id FROM "RearPort" WHERE "deviceId" = ANY($1)
         UNION SELECT ct.id FROM "CircuitTermination" ct JOIN "Circuit" c ON c.id = ct."circuitId"
           WHERE c."organizationId" = $2`,
        [deviceIds, organization.id],
      );
      const portIds = ports.rows.map((row: { id: string }) => row.id);
      await client.query(
        `DELETE FROM "Cable" WHERE id IN (SELECT "cableId" FROM "CableTermination" WHERE "terminationId" = ANY($1))`,
        [portIds],
      );
      for (const table of ['FrontPort', 'RearPort', 'PowerOutlet', 'PowerPort', 'ConsolePort', 'ConsoleServerPort']) {
        await client.query(`DELETE FROM "${table}" WHERE "deviceId" = ANY($1)`, [deviceIds]);
      }
      await client.query(`DELETE FROM "Interface" WHERE "deviceId" = ANY($1)`, [deviceIds]);
      await client.query(`DELETE FROM "Circuit" WHERE "organizationId" = $1`, [organization.id]);
      await client.query(`DELETE FROM "Device" WHERE id = ANY($1)`, [deviceIds]);
      for (const table of ['IpAddress', 'Changelog']) {
        await client.query(`DELETE FROM "${table}" WHERE "organizationId" = $1`, [organization.id]);
      }
      await client.query(`UPDATE "Organization" SET "tenantType" = 'DemandCustomer' WHERE id = $1`, [organization.id]);
      await client.query('COMMIT');
    } catch (cleanupFailure) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw cleanupFailure;
    }
  });
}

async function withClient<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end();
  }
}
