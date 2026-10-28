import type { Browser } from '@e2e-dev/web';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { type AuthApi, createUser, requestFailed, type TestUser } from './auth.js';
import { createOrganization, type Organization, page, parseResponse, setActiveOrganization } from './organizations.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SUPPLIER_ORGANIZATION_ID = '00000000-0000-0000-0000-000000000000';
const SIM_ZONE_NAME = 'sim-zone';
const DEVICE_NAME_PREFIX = 'verify-';

// The seeded fleet's single-SSD shape, so the reprovision form renders a disk group for these fixtures.
export const STORAGE_LAYOUTS = {
  configs: [
    {
      disks: [{ name: 'sda', wwn: '0x5005251600000001', serial: 'VERIFY0000000001' }],
      disk_type: 'ssd',
      num_disks: 1,
      capabilities: ['direct', 'lvm'],
      file_systems: ['ext4', 'xfs'],
      size_per_disk: 42_949_672_960,
      disk_group_name: 'VERIFY_SSD_40GB',
    },
  ],
  default: {
    os_disks_group: { group: 'VERIFY_SSD_40GB', config: 'lvm', mountpoint: '/', file_system: 'ext4' },
    data_disks_groups: [],
    cold_storage_disks_groups: [],
  },
};

const StatusSchema = z.object({ value: z.string(), label: z.string() });

export const DeploymentSummarySchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  status: StatusSchema,
  powerStatus: StatusSchema,
  location: z.string(),
  networking: z.object({
    ipv4: z.string().nullable().optional(),
    ipv6: z.string().nullable().optional(),
  }),
  specs: z.object({
    operating_system: z.string().nullable().optional(),
    current_rescue_operating_system_name: z.string().nullable().optional(),
  }),
  customer: z.object({ deviceName: z.string() }),
  project: z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() }),
  isLocked: z.boolean(),
});

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  deployments: z.array(DeploymentSummarySchema),
});

export type DeploymentSummary = z.infer<typeof DeploymentSummarySchema>;
export type Project = z.infer<typeof ProjectSchema>;

export interface SeededDeployment {
  id: string;
  nickname: string;
  deviceId: string;
  serverId: string;
  ipId: string;
  interfaceId: string;
  ipv4: string;
}

export interface DeploymentLab {
  user: TestUser;
  api: AuthApi;
  organization: Organization;
  defaultProject: Project;
  spareProject: Project;
  powered: SeededDeployment;
  poweredOff: SeededDeployment;
  rescuing: SeededDeployment;
}

export interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
}

type SeedKey = 'powered' | 'poweredOff' | 'rescuing';

interface SeedSpec {
  key: SeedKey;
  nickname: string;
  power: 'On' | 'Off';
  rescue: boolean;
  inSpareProject: boolean;
}

const SEEDS: readonly SeedSpec[] = [
  { key: 'powered', nickname: 'verify-online', power: 'On', rescue: false, inSpareProject: false },
  { key: 'poweredOff', nickname: 'verify-halted', power: 'Off', rescue: false, inSpareProject: false },
  { key: 'rescuing', nickname: 'verify-rescue', power: 'On', rescue: true, inSpareProject: true },
];

export async function withDeploymentLab(run: (lab: DeploymentLab) => Promise<void>): Promise<void> {
  const { user, api } = await createUser();
  const organization = await createOrganization(api, 'deployments');
  await setActiveOrganization(api, organization.id);
  await runInDeploymentLab({ user, api, organization }, run);
}

export async function runInDeploymentLab(
  owner: { user: TestUser; api: AuthApi; organization: Organization },
  run: (lab: DeploymentLab) => Promise<void>,
): Promise<void> {
  const { user, api, organization } = owner;
  const defaultProject = (await listProjects(api)).find((candidate) => candidate.isDefault);
  if (!defaultProject) throw new Error(`${organization.name} was created without a default project`);
  const spareProject = await createProject(api, `Spare ${Date.now().toString(36)}`);

  const userId = parseResponse(
    await api.request('GET', '/api/v1/auth/get-session'),
    200,
    z.object({ user: z.object({ id: z.string() }) }),
    'reading the signed-in user',
  ).user.id;

  const planned = SEEDS.map((spec) => planDeployment(spec));
  try {
    for (const deployment of planned) {
      await insertDeployment(deployment, {
        userId,
        organizationId: organization.id,
        projectId: deployment.spec.inSpareProject ? spareProject.id : defaultProject.id,
      });
    }
    const lab: DeploymentLab = {
      user,
      api,
      organization,
      defaultProject,
      spareProject,
      powered: seededFor(planned, 'powered'),
      poweredOff: seededFor(planned, 'poweredOff'),
      rescuing: seededFor(planned, 'rescuing'),
    };
    await run(lab);
  } finally {
    await removeDeployments(planned);
  }
}

export async function listProjects(api: AuthApi): Promise<Project[]> {
  const response = await api.request('GET', '/api/v1/deployments/projects?pageSize=100');
  const projects = parseResponse(response, 200, page(ProjectSchema), 'listing deployment projects').data;
  return projects.sort((left, right) => left.name.localeCompare(right.name));
}

export async function createProject(api: AuthApi, name: string): Promise<Project> {
  const response = await api.request('POST', '/api/v1/deployments/projects', { name });
  return parseResponse(response, 201, ProjectSchema, 'creating a deployment project');
}

export async function updateProject(
  api: AuthApi,
  projectId: string,
  body: { name?: string; isDefault?: boolean },
): Promise<Project> {
  const response = await api.request('PATCH', `/api/v1/deployments/projects/${projectId}`, body);
  return parseResponse(response, 200, ProjectSchema, 'updating a deployment project');
}

export function callStatus(api: AuthApi, method: string, path: string, body?: unknown): Promise<number> {
  return status(api, method, path, body);
}

// The last-project guard only fires when a sole project is not default — a state the product's own
// flows cannot reach, since some project is always default. Reach it directly to prove the guard.
export async function clearDefaultFlag(projectId: string): Promise<void> {
  const client = await connect();
  try {
    await client.query(`UPDATE "DeploymentProject" SET "isDefault" = false WHERE id = $1`, [projectId]);
  } finally {
    await client.end();
  }
}

export async function moveDeployments(
  api: AuthApi,
  targetProjectId: string,
  sourceProjectId: string,
  deploymentIds: string[],
): Promise<void> {
  const response = await api.request('PUT', `/api/v1/deployments/projects/${targetProjectId}/deployments`, {
    deploymentIds,
    sourceProjectId,
  });
  if (response.status !== 200) throw requestFailed('moving deployments between projects', response);
}

export async function readDeployment(api: AuthApi, deploymentId: string): Promise<DeploymentSummary> {
  const response = await api.request('GET', `/api/v1/deployments/${deploymentId}`);
  return parseResponse(response, 200, DeploymentSummarySchema, 'reading a deployment');
}

export async function listDeployments(api: AuthApi): Promise<DeploymentSummary[]> {
  const response = await api.request('GET', '/api/v1/deployments?pageSize=100');
  return parseResponse(response, 200, page(DeploymentSummarySchema), 'listing deployments').data;
}

export async function createSshKey(api: AuthApi): Promise<string> {
  const response = await api.request('POST', '/api/v1/sshkeys', {
    name: `verify-${Date.now().toString(36)}`,
    key: freshSshPublicKey(),
  });
  return parseResponse(response, 201, z.object({ id: z.string() }), 'creating an ssh key').id;
}

// Answers the page's deployment mutations the way the hub does, so a verification can prove the
// request was sent without changing a shared node's power state (that needs the device fleet).
export async function recordDeploymentActions(browser: Browser): Promise<RecordedCall[]> {
  const calls: RecordedCall[] = [];
  await browser.route(/\/api\/v1\/deployments\/[^/?]+/, async (route) => {
    if (route.request.method === 'GET') {
      await route.fallback();
      return;
    }
    const url = new URL(route.request.url);
    const postData = route.request.postData;
    calls.push({
      method: route.request.method,
      path: url.pathname,
      body: postData === undefined ? null : parseJson(postData),
    });
    if (url.pathname.endsWith('/rescue-mode/activate') || url.pathname.endsWith('/rescue-mode/deactivate')) {
      await route.fulfill({ json: { success: true, message: 'Rescue mode', planId: randomUUID() } });
      return;
    }
    await route.fulfill({ json: { success: true, jobId: randomUUID() } });
  });
  return calls;
}

export function callsTo(calls: RecordedCall[], suffix: string): RecordedCall[] {
  return calls.filter((call) => call.path.endsWith(suffix));
}

interface PlannedDeployment extends SeededDeployment {
  spec: SeedSpec;
}

function planDeployment(spec: SeedSpec): PlannedDeployment {
  return {
    spec,
    id: randomUUID(),
    nickname: spec.nickname,
    deviceId: randomUUID(),
    serverId: randomUUID(),
    ipId: randomUUID(),
    interfaceId: randomUUID(),
    ipv4: `198.18.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 254) + 1}`,
  };
}

function seededFor(planned: PlannedDeployment[], key: SeedKey): SeededDeployment {
  const match = planned.find((deployment) => deployment.spec.key === key);
  if (!match) throw new Error(`no seeded ${key} deployment`);
  return match;
}

async function insertDeployment(
  deployment: PlannedDeployment,
  input: { userId: string; organizationId: string; projectId: string },
): Promise<void> {
  const client = await connect();
  try {
    await client.query(
      `INSERT INTO "Device" (id, name, status, role, "zoneId", "supplierId", architecture, "updatedAt")
       VALUES ($1, $2, 'ACTIVE', 'Server', (SELECT id FROM "Zone" WHERE name = $3 AND "deletedAt" IS NULL), $4, 'x86_64', NOW())`,
      [
        deployment.deviceId,
        `${DEVICE_NAME_PREFIX}${deployment.id.slice(0, 8)}`,
        SIM_ZONE_NAME,
        SUPPLIER_ORGANIZATION_ID,
      ],
    );
    await client.query(
      `INSERT INTO "Interface" (id, name, type, enabled, "macAddress", "mgmtOnly", "deviceId", "updatedAt")
       VALUES ($1, 'eth0', 'ETHERNET_25G', true, $2, false, $3, NOW())`,
      [deployment.interfaceId, macFor(deployment.interfaceId), deployment.deviceId],
    );
    await client.query(
      `INSERT INTO "IpAddress" (id, address, status, "organizationId", "assignedObjectType", "assignedObjectId", "interfaceId", "updatedAt")
       VALUES ($1, $2::inet, 'ACTIVE', $3, 'Interface', $4, $5, NOW())`,
      [
        deployment.ipId,
        `${deployment.ipv4}/32`,
        SUPPLIER_ORGANIZATION_ID,
        deployment.interfaceId,
        deployment.interfaceId,
      ],
    );
    await client.query(`UPDATE "Device" SET "primaryIp4Id" = $2 WHERE id = $1`, [deployment.deviceId, deployment.ipId]);
    await client.query(
      `INSERT INTO "Cpu" (id, "socketIndex", model, architecture, "coreCount", "threadCount", "deviceId", "updatedAt")
       VALUES ($1, 0, 'Verify Xeon Platinum', 'x86_64', 8, 16, $2, NOW())`,
      [randomUUID(), deployment.deviceId],
    );
    await client.query(
      `INSERT INTO "MemoryConfig" (id, "totalSizeMb", "populatedDimms", "totalSlots", "deviceId", "updatedAt")
       VALUES ($1, 65536, 4, 8, $2, NOW())`,
      [randomUUID(), deployment.deviceId],
    );
    await client.query(
      `INSERT INTO "StorageDrive" (id, name, type, wwn, serial, "sizeBytes", "deviceId", "updatedAt")
       VALUES ($1, 'sda', 'SSD', '0x5005251600000001', 'VERIFY0000000001', 42949672960, $2, NOW())`,
      [randomUUID(), deployment.deviceId],
    );
    await client.query(
      `INSERT INTO "Server" (id, "deviceId", "lifecycleStatus", "powerStatus", "storageLayouts", "createdAt", "updatedAt")
       VALUES ($1, $2, 'PROVISIONED', $3, $4::jsonb, NOW(), NOW())`,
      [deployment.serverId, deployment.deviceId, deployment.spec.power, JSON.stringify(STORAGE_LAYOUTS)],
    );
    await client.query(
      `INSERT INTO "Deployment" (id, nickname, "startDate", type, "serverId", "deployerId", "customerId",
         "baseLayerId", "rescueLayerId", "deploymentProjectId", "createdAt", "updatedAt")
       VALUES ($1, $2, NOW(), 'SELF_SERVICE', $3, $4, $5,
         (SELECT id FROM "Layer" WHERE slug = 'debian-12'),
         (SELECT id FROM "Layer" WHERE slug = $6),
         $7, NOW(), NOW())`,
      [
        deployment.id,
        deployment.nickname,
        deployment.serverId,
        input.userId,
        input.organizationId,
        deployment.spec.rescue ? 'brokkr-live' : null,
        input.projectId,
      ],
    );
  } finally {
    await client.end();
  }
}

// One transaction so a partial cleanup surfaces instead of silently leaving rows behind.
async function removeDeployments(deployments: PlannedDeployment[]): Promise<void> {
  if (deployments.length === 0) return;
  const client = await connect();
  try {
    await client.query('BEGIN');
    await client.query(`DELETE FROM "Deployment" WHERE id = ANY($1)`, [deployments.map((entry) => entry.id)]);
    await client.query(`DELETE FROM "IpAddress" WHERE id = ANY($1)`, [deployments.map((entry) => entry.ipId)]);
    await client.query(`DELETE FROM "Interface" WHERE id = ANY($1)`, [deployments.map((entry) => entry.interfaceId)]);
    await client.query(`DELETE FROM "Device" WHERE id = ANY($1)`, [deployments.map((entry) => entry.deviceId)]);
    await client.query('COMMIT');
  } catch (cleanupFailure) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw cleanupFailure;
  } finally {
    await client.end();
  }
}

function macFor(seed: string): string {
  const hex = seed.replaceAll('-', '').slice(0, 12);
  return `02:${hex.slice(0, 2)}:${hex.slice(2, 4)}:${hex.slice(4, 6)}:${hex.slice(6, 8)}:${hex.slice(8, 10)}`;
}

async function connect(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}

async function status(api: AuthApi, method: string, path: string, body?: unknown): Promise<number> {
  return (await api.request(method, path, body)).status;
}

function parseJson(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return text;
  }
}

function freshSshPublicKey(): string {
  const der = generateKeyPairSync('ed25519').publicKey.export({ format: 'der', type: 'spki' });
  const type = Buffer.from('ssh-ed25519');
  const raw = der.subarray(der.length - 32);
  const blob = Buffer.concat([lengthPrefix(type), type, lengthPrefix(raw), raw]);
  return `ssh-ed25519 ${blob.toString('base64')} verify@brokkr.local`;
}

function lengthPrefix(bytes: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return length;
}
