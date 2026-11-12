import type { Locator, Screen } from 'e2e';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, createUser, requestFailed, type TestUser } from './auth.js';
import { ownerApi, parseResponse, setActiveOrganization } from './organizations.js';
import { findMember, inviteMember, systemRole, type SystemRoleSlug } from './team.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';

export const OPERATOR_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';
export const HOME_ZONE = 'sim-zone';
export const FAR_ZONE = 'sim-zone-maintenance';

export interface DeviceType {
  label: string;
  plural: string;
  path: string;
  api: string;
  role: string;
  table: string;
  seeded: string;
  passive: boolean;
}

export const DEVICE_TYPES = {
  switch: {
    label: 'Switch',
    plural: 'Switches',
    path: '/dcim/switches',
    api: '/api/v1/switches',
    role: 'Switch',
    table: 'Switch',
    seeded: 'sim-switch-a',
    passive: false,
  },
  router: {
    label: 'Router',
    plural: 'Routers',
    path: '/dcim/routers',
    api: '/api/v1/routers',
    role: 'Router',
    table: 'Router',
    seeded: 'sim-router-a',
    passive: false,
  },
  pdu: {
    label: 'PDU',
    plural: 'PDUs',
    path: '/dcim/pdus',
    api: '/api/v1/pdus',
    role: 'PDU',
    table: 'Pdu',
    seeded: 'sim-pdu-a',
    passive: false,
  },
  cdu: {
    label: 'CDU',
    plural: 'CDUs',
    path: '/dcim/cdus',
    api: '/api/v1/cdus',
    role: 'CDU',
    table: 'Cdu',
    seeded: 'sim-cdu-a',
    passive: false,
  },
  patchPanel: {
    label: 'Patch Panel',
    plural: 'Patch Panels',
    path: '/dcim/patch-panels',
    api: '/api/v1/patch-panels',
    role: 'PatchPanel',
    table: 'PatchPanel',
    seeded: 'sim-patchpanel-a',
    passive: true,
  },
  rackBrush: {
    label: 'Rack Brush',
    plural: 'Rack Brushes',
    path: '/dcim/rack-brushes',
    api: '/api/v1/rack-brushes',
    role: 'RackBrush',
    table: 'RackBrush',
    seeded: 'sim-rackbrush-a',
    passive: true,
  },
} satisfies Record<string, DeviceType>;

export type DeviceKind = keyof typeof DEVICE_TYPES;
export const DEVICE_KINDS: readonly DeviceKind[] = ['switch', 'router', 'pdu', 'cdu', 'patchPanel', 'rackBrush'];

export interface LabDevice {
  id: string;
  name: string;
}

export interface DeviceSet {
  active: LabDevice;
  far: LabDevice;
  retired: LabDevice;
}

export interface DeviceLab {
  tag: string;
  rack: { id: string; name: string };
  devices: Record<DeviceKind, DeviceSet>;
  power: { inlet: string; maximumDraw: number; allocatedDraw: number };
}

export interface Teammate {
  user: TestUser;
  api: AuthApi;
}

const StoredDeviceBody = z.object({
  deviceId: z.string(),
  name: z.string(),
  nickname: z.string().nullable(),
  description: z.string().nullable(),
  deletedAt: z.string().nullable(),
});

export type StoredDevice = z.infer<typeof StoredDeviceBody>;

const POWER = { inlet: 'INPUT', maximumDraw: 5000, allocatedDraw: 300 };

// Active switch: interface, console, power port, cables and a rack unit. Active PDU: an inlet feeding an outlet
// cabled to the switch, so its utilization has a draw. Active patch panel: front/rear ports, a cable, a rack unit.
export async function withDeviceLab(run: (lab: DeviceLab) => Promise<void>): Promise<void> {
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const lab: DeviceLab = {
    tag,
    rack: { id: randomUUID(), name: `verify-rack-${tag}` },
    devices: planDevices(tag),
    power: POWER,
  };
  const ports = {
    interface: randomUUID(),
    console: randomUUID(),
    powerPort: randomUUID(),
    inlet: randomUUID(),
    outlet: randomUUID(),
    rear: randomUUID(),
    front: randomUUID(),
    powerCable: randomUUID(),
    dataCable: randomUUID(),
  };
  await transaction(async (client) => {
    await client.query(
      `INSERT INTO "Rack" (id, name, status, "heightU", "zoneId", "organizationId", "updatedAt")
       VALUES ($1, $2, 'ACTIVE', 42, (SELECT id FROM "Zone" WHERE name = $3 AND "deletedAt" IS NULL), $4, NOW())`,
      [lab.rack.id, lab.rack.name, HOME_ZONE, OPERATOR_ORGANIZATION_ID],
    );
    for (const kind of DEVICE_KINDS) {
      const set = lab.devices[kind];
      await insertDevice(client, kind, set.active, HOME_ZONE, false);
      await insertDevice(client, kind, set.far, FAR_ZONE, false);
      await insertDevice(client, kind, set.retired, HOME_ZONE, true);
    }
    const { switch: network, pdu, patchPanel, rackBrush } = lab.devices;
    await client.query(
      `INSERT INTO "Interface" (id, name, type, enabled, "mgmtOnly", speed, "deviceId", "updatedAt")
       VALUES ($1, 'swp1', 'ETHERNET_25G', true, false, 25000, $2, NOW())`,
      [ports.interface, network.active.id],
    );
    await client.query(
      `INSERT INTO "ConsolePort" (id, name, type, speed, "deviceId", "updatedAt")
       VALUES ($1, 'console0', 'RJ45', 115200, $2, NOW())`,
      [ports.console, network.active.id],
    );
    await client.query(
      `INSERT INTO "PowerPort" (id, name, type, "maximumDraw", "allocatedDraw", "deviceId", "updatedAt")
       VALUES ($1, 'PSU1', 'IEC_C14', 500, $2, $3, NOW()), ($4, $5, 'IEC_C20', $6, 0, $7, NOW())`,
      [
        ports.powerPort,
        POWER.allocatedDraw,
        network.active.id,
        ports.inlet,
        POWER.inlet,
        POWER.maximumDraw,
        pdu.active.id,
      ],
    );
    await client.query(
      `INSERT INTO "PowerOutlet" (id, name, type, "feedLegPhase", "deviceId", "powerPortId", "updatedAt")
       VALUES ($1, 'Outlet-1', 'IEC_C13', 'A', $2, $3, NOW())`,
      [ports.outlet, pdu.active.id, ports.inlet],
    );
    await client.query(
      `INSERT INTO "RearPort" (id, name, type, positions, "deviceId", "updatedAt") VALUES ($1, 'RP-01', 'LC', 1, $2, NOW())`,
      [ports.rear, patchPanel.active.id],
    );
    await client.query(
      `INSERT INTO "FrontPort" (id, name, type, "rearPortId", "rearPortPosition", "deviceId", "updatedAt")
       VALUES ($1, 'FP-01', 'LC', $2, 1, $3, NOW())`,
      [ports.front, ports.rear, patchPanel.active.id],
    );
    await insertCable(
      client,
      ports.powerCable,
      'POWER',
      ['POWER_OUTLET', ports.outlet],
      ['POWER_PORT', ports.powerPort],
    );
    await insertCable(client, ports.dataCable, 'SMF_OS2', ['FRONT_PORT', ports.front], ['INTERFACE', ports.interface]);
    for (const [device, position, face] of [
      [network.active, 40, 'FRONT'],
      [patchPanel.active, 39, 'FRONT'],
      [rackBrush.active, 38, 'FRONT'],
    ] satisfies [LabDevice, number, string][]) {
      await client.query(
        `INSERT INTO "DeviceRackAssignment" (id, position, face, "heightU", "deviceId", "rackId", "updatedAt")
         VALUES ($1, $2, $3::"RackFace", 1, $4, $5, NOW())`,
        [randomUUID(), position, face, device.id, lab.rack.id],
      );
    }
  });
  try {
    await run(lab);
  } finally {
    await removeLab(lab, [ports.powerCable, ports.dataCable]);
  }
}

export async function withSupplierTeammate(role: SystemRoleSlug, run: (teammate: Teammate) => Promise<void>) {
  const owner = await ownerApi();
  await setActiveOrganization(owner, OPERATOR_ORGANIZATION_ID);
  const { user, api } = await createUser();
  const invitationId = await inviteMember(owner, user.email, (await systemRole(owner, role)).id);
  const accepted = await api.request('POST', `/api/v1/users/invitations/${invitationId}/accept`, {});
  if (accepted.status !== 200) throw requestFailed('accepting the supplier invitation', accepted);
  try {
    await setActiveOrganization(api, OPERATOR_ORGANIZATION_ID);
    await run({ user, api });
  } finally {
    const membership = await findMember(owner, user.email);
    const removed = await owner.request('DELETE', `/api/v1/organizations/memberships/${membership.id}`);
    if (removed.status !== 200) throw requestFailed('removing the supplier membership', removed);
  }
}

export async function readDevice(api: AuthApi, kind: DeviceKind, deviceId: string): Promise<StoredDevice> {
  const response = await api.request('GET', `${DEVICE_TYPES[kind].api}/${deviceId}`);
  return parseResponse(response, 200, StoredDeviceBody, `reading the ${DEVICE_TYPES[kind].label}`);
}

export function detailPath(kind: DeviceKind, deviceId: string, tab = ''): string {
  return `${DEVICE_TYPES[kind].path}/${deviceId}${tab ? `/${tab}` : ''}`;
}

export function zoneFilter(zone: string): string {
  return `filters=${encodeURIComponent(`zone:eq:${zone}`)}`;
}

export function deviceTabs(screen: Screen): Locator {
  return screen.getByRole('main').getByRole('navigation').first();
}

function planDevices(tag: string): Record<DeviceKind, DeviceSet> {
  const plan = (kind: DeviceKind): DeviceSet => {
    const base = `verify-${DEVICE_TYPES[kind].role.toLowerCase()}-${tag}`;
    return {
      active: { id: randomUUID(), name: base },
      far: { id: randomUUID(), name: `${base}-far` },
      retired: { id: randomUUID(), name: `${base}-old` },
    };
  };
  return {
    switch: plan('switch'),
    router: plan('router'),
    pdu: plan('pdu'),
    cdu: plan('cdu'),
    patchPanel: plan('patchPanel'),
    rackBrush: plan('rackBrush'),
  };
}

async function insertDevice(
  client: pg.Client,
  kind: DeviceKind,
  device: LabDevice,
  zone: string,
  retired: boolean,
): Promise<void> {
  const type = DEVICE_TYPES[kind];
  await client.query(
    `INSERT INTO "Device" (id, name, status, role, "zoneId", "supplierId", "deletedAt", "updatedAt")
     VALUES ($1, $2, $3::"DeviceStatus", $4::"DeviceRole", (SELECT id FROM "Zone" WHERE name = $5 AND "deletedAt" IS NULL),
       $6, $7, NOW())`,
    [
      device.id,
      device.name,
      retired ? 'MAINTENANCE' : 'ACTIVE',
      type.role,
      zone,
      OPERATOR_ORGANIZATION_ID,
      retired ? new Date() : null,
    ],
  );
  await client.query(`INSERT INTO "${type.table}" (id, "deviceId", "updatedAt") VALUES ($1, $2, NOW())`, [
    randomUUID(),
    device.id,
  ]);
}

async function insertCable(
  client: pg.Client,
  cableId: string,
  type: string,
  a: [string, string],
  b: [string, string],
): Promise<void> {
  await client.query(
    `INSERT INTO "Cable" (id, type, status, label, "updatedAt") VALUES ($1, $2::"CableType", 'CONNECTED', $3, NOW())`,
    [cableId, type, `verify-${cableId.slice(0, 8)}`],
  );
  for (const [side, [terminationType, terminationId]] of [
    ['A', a],
    ['B', b],
  ] satisfies [string, [string, string]][]) {
    await client.query(
      `INSERT INTO "CableTermination" (id, "cableSide", "terminationType", "terminationId", "cableId")
       VALUES ($1, $2::"CableSide", $3::"CableTerminationType", $4, $5)`,
      [randomUUID(), side, terminationType, terminationId, cableId],
    );
  }
}

async function removeLab(lab: DeviceLab, cableIds: string[]): Promise<void> {
  const deviceIds = DEVICE_KINDS.flatMap((kind) => Object.values(lab.devices[kind]).map((device) => device.id));
  await transaction(async (client) => {
    await client.query(`DELETE FROM "Cable" WHERE id = ANY($1)`, [cableIds]);
    for (const table of ['FrontPort', 'RearPort', 'PowerOutlet', 'PowerPort', 'ConsolePort', 'Interface']) {
      await client.query(`DELETE FROM "${table}" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    }
    await client.query(`DELETE FROM "DeviceRackAssignment" WHERE "deviceId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "TagAssignment" WHERE "objectId" = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "Device" WHERE id = ANY($1)`, [deviceIds]);
    await client.query(`DELETE FROM "Rack" WHERE id = $1`, [lab.rack.id]);
  });
}

async function transaction(work: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    try {
      await work(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    await client.end();
  }
}
