import { generateKeyPairSync } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { apiKeyRequest, type AuthApi, createUser, requestFailed } from './auth.js';
import {
  createOrganization,
  type Organization,
  ownerApi,
  page,
  parseResponse,
  setActiveOrganization,
} from './organizations.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const DAY_MS = 24 * 60 * 60 * 1000;

const ApiKeyBody = z.object({
  id: z.string(),
  key: z.string(),
  expiresAt: z.string().nullable(),
  permissions: z.array(z.string()).nullable(),
});
const IdBody = z.object({ id: z.string() });
const NamedBody = z.object({ id: z.string(), name: z.string() });
const ProjectBody = z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() });
const WebhookBody = z.object({ id: z.string(), endpoint: z.string() });

export type ApiKey = z.infer<typeof ApiKeyBody>;
export type Webhook = z.infer<typeof WebhookBody>;
export type Project = z.infer<typeof ProjectBody>;
export type Paths = Record<string, string>;
export type OwnPaths = { apiKey: string; webhook: string; sshKey: string; project: string };
export type SupplierPaths = { deployment: string; server: string; zone: string };

export interface Call {
  method: string;
  path: string;
  body?: unknown;
}

export interface OwnRecords {
  apiKey: ApiKey;
  webhook: Webhook;
  sshKeyId: string;
  project: Project;
}

export interface SupplierRecords {
  deployment: { id: string; nickname: string };
  server: { id: string; name: string };
  zone: { id: string; name: string };
}

export class Tenant {
  constructor(
    readonly email: string,
    readonly api: AuthApi,
    readonly organization: Organization,
    private readonly registry: Tenant[],
  ) {
    registry.push(this);
  }

  async activate(): Promise<void> {
    await setActiveOrganization(this.api, this.organization.id);
  }

  async addOrganization(label: string): Promise<Tenant> {
    const tenant = new Tenant(this.email, this.api, await createOrganization(this.api, label), this.registry);
    await tenant.activate();
    return tenant;
  }

  async createApiKey(options: { permissions?: string[]; expiresInDays?: number } = {}): Promise<ApiKey> {
    const response = await this.api.request('POST', '/api/v1/organizations/api-keys', {
      name: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      ...(options.expiresInDays === undefined ? {} : { expiresIn: options.expiresInDays * DAY_MS }),
      ...(options.permissions === undefined ? {} : { permissions: options.permissions }),
    });
    if (response.status !== 201) throw requestFailed('api key creation', response);
    const parsed = ApiKeyBody.safeParse(response.body);
    if (!parsed.success) {
      throw new Error(
        `api key creation returned an unexpected body: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`,
      );
    }
    return parsed.data;
  }

  async deleteApiKey(id: string): Promise<void> {
    const response = await this.api.request('DELETE', `/api/v1/organizations/api-keys/${id}`);
    if (response.status !== 204) throw requestFailed('api key deletion', response);
  }

  async createWebhook(): Promise<Webhook> {
    const response = await this.api.request('POST', '/api/v1/organizations/webhooks', {
      endpoint: `https://example.com/verify-${Date.now().toString(36)}`,
      events: ['DEPLOYMENT_INTERRUPTED'],
      isActive: false,
    });
    return parseResponse(response, 201, WebhookBody, 'webhook creation');
  }

  async createSshKey(): Promise<string> {
    const response = await this.api.request('POST', '/api/v1/sshkeys', {
      name: `verify-${Date.now().toString(36)}`,
      key: freshSshPublicKey(),
    });
    return parseResponse(response, 201, IdBody, 'ssh key creation').id;
  }

  async defaultProject(): Promise<Project> {
    const response = await this.api.request('GET', '/api/v1/deployments/projects?pageSize=100');
    const projects = parseResponse(response, 200, page(ProjectBody), 'listing deployment projects').data;
    const project = projects.find((candidate) => candidate.isDefault);
    if (!project) throw new Error(`${this.organization.name} has no default project`);
    return project;
  }

  async createRecords(): Promise<OwnRecords> {
    return {
      apiKey: await this.createApiKey(),
      webhook: await this.createWebhook(),
      sshKeyId: await this.createSshKey(),
      project: await this.defaultProject(),
    };
  }

  async listedIds(): Promise<Record<string, string[]>> {
    const lists: Paths = {
      apiKeys: '/api/v1/organizations/api-keys',
      webhooks: '/api/v1/organizations/webhooks',
      sshKeys: '/api/v1/sshkeys/organization',
      projects: '/api/v1/deployments/projects',
      deployments: '/api/v1/deployments',
      servers: '/api/v1/servers',
      zones: '/api/v1/zones',
    };
    const listed: Record<string, string[]> = {};
    for (const [name, path] of Object.entries(lists)) {
      const response = await this.api.request('GET', `${path}?pageSize=100`);
      listed[name] = parseResponse(response, 200, page(IdBody), `listing ${name}`)
        .data.map((record) => record.id)
        .sort();
    }
    return listed;
  }

  async removeEverything(): Promise<void> {
    await this.activate();
    const failures = [
      ...(await this.removeAll('/api/v1/organizations/api-keys', undefined, 204)),
      ...(await this.removeAll('/api/v1/organizations/webhooks', {}, 204)),
      ...(await this.removeAll('/api/v1/sshkeys', undefined, 200)),
    ];
    if (failures.length > 0) {
      throw new AggregateError(failures, `cleanup left records behind in ${this.organization.name}`);
    }
  }

  private async removeAll(path: string, body: unknown, status: number): Promise<unknown[]> {
    const failures: unknown[] = [];
    let ids: string[];
    try {
      const response = await this.api.request('GET', `${path}?pageSize=100`);
      ids = parseResponse(response, 200, page(IdBody), `listing ${path} for cleanup`).data.map((record) => record.id);
    } catch (error) {
      return [error];
    }
    for (const id of ids) {
      const response = await this.api.request('DELETE', `${path}/${id}`, body);
      if (response.status !== status && response.status !== 404) {
        failures.push(requestFailed(`cleanup of ${path}/${id}`, response));
      }
    }
    return failures;
  }
}

export async function withTenants(
  run: (newTenant: (label: string) => Promise<Tenant>) => Promise<void>,
): Promise<void> {
  const registry: Tenant[] = [];
  const newTenant = async (label: string): Promise<Tenant> => {
    const { user, api } = await createUser();
    const tenant = new Tenant(user.email, api, await createOrganization(api, label), registry);
    await tenant.activate();
    return tenant;
  };
  let failure: unknown = null;
  try {
    await run(newTenant);
  } catch (error) {
    failure = error;
  }
  const cleanupFailures: unknown[] = [];
  for (const tenant of registry.reverse()) {
    try {
      await tenant.removeEverything();
    } catch (error) {
      cleanupFailures.push(error);
    }
  }
  if (failure !== null && cleanupFailures.length > 0) {
    throw new AggregateError([failure, ...cleanupFailures], 'the test failed and the cleanup failed too');
  }
  if (failure !== null) throw failure;
  if (cleanupFailures.length > 0) throw new AggregateError(cleanupFailures, 'the cleanup failed');
}

export function recordPaths(records: OwnRecords): OwnPaths {
  return {
    apiKey: `/api/v1/organizations/api-keys/${records.apiKey.id}`,
    webhook: `/api/v1/organizations/webhooks/${records.webhook.id}`,
    sshKey: `/api/v1/sshkeys/${records.sshKeyId}`,
    project: `/api/v1/deployments/projects/${records.project.id}`,
  };
}

export async function supplierRecords(): Promise<SupplierRecords> {
  const owner = await ownerApi();
  const deployment = await firstListed(owner, '/api/v1/deployments', IdBody, 'deployments');
  const server = await firstListed(owner, '/api/v1/servers', NamedBody, 'servers');
  const zone = await firstListed(owner, '/api/v1/zones', NamedBody, 'zones');
  return { deployment: { id: deployment.id, nickname: await deploymentNickname(deployment.id) }, server, zone };
}

export function supplierPaths(records: SupplierRecords): SupplierPaths {
  return {
    deployment: `/api/v1/deployments/${records.deployment.id}`,
    server: `/api/v1/servers/${records.server.id}`,
    zone: `/api/v1/zones/${records.zone.id}`,
  };
}

export function statuses(api: AuthApi, method: string, paths: Paths): Promise<Record<string, number>> {
  return callStatuses(api, Object.fromEntries(Object.entries(paths).map(([name, path]) => [name, { method, path }])));
}

export async function callStatuses(api: AuthApi, calls: Record<string, Call>): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const [name, call] of Object.entries(calls)) {
    result[name] = (await api.request(call.method, call.path, call.body)).status;
  }
  return result;
}

export function everyStatus(calls: Record<string, unknown>, status: number): Record<string, number> {
  return Object.fromEntries(Object.keys(calls).map((name) => [name, status]));
}

export function crossTenantWrites(
  own: OwnPaths,
  supplier: SupplierPaths,
  records: SupplierRecords,
): Record<string, Call> {
  const webhook = { endpoint: 'https://example.com/verify-hijacked', events: ['DEPLOYMENT_INTERRUPTED'] };
  return {
    apiKeyUpdate: { method: 'PATCH', path: own.apiKey, body: { permissions: ['webhook:read'] } },
    apiKeyDelete: { method: 'DELETE', path: own.apiKey },
    webhookUpdate: { method: 'PATCH', path: own.webhook, body: webhook },
    webhookDelete: { method: 'DELETE', path: own.webhook, body: {} },
    sshKeyDelete: { method: 'DELETE', path: own.sshKey },
    projectUpdate: { method: 'PATCH', path: own.project, body: { name: 'Verify hijacked', isDefault: true } },
    projectDelete: { method: 'DELETE', path: own.project },
    deploymentRename: { method: 'PATCH', path: supplier.deployment, body: { name: records.deployment.nickname } },
    serverRename: { method: 'PATCH', path: `${supplier.server}/nickname`, body: { nickname: records.server.name } },
    zoneRename: { method: 'PATCH', path: `${supplier.zone}/name`, body: { name: records.zone.name } },
  };
}

export async function recordState(api: AuthApi, records: OwnRecords): Promise<Record<string, unknown>> {
  const paths = recordPaths(records);
  const apiKey = parseResponse(
    await api.request('GET', paths.apiKey),
    200,
    z.object({ permissions: z.array(z.string()).nullable() }),
    'reading the api key',
  );
  const webhook = parseResponse(await api.request('GET', paths.webhook), 200, WebhookBody, 'reading the webhook');
  const project = parseResponse(await api.request('GET', paths.project), 200, ProjectBody, 'reading the project');
  const sshKey = parseResponse(await api.request('GET', paths.sshKey), 200, IdBody, 'reading the ssh key');
  return {
    apiKeyPermissions: apiKey.permissions,
    webhookEndpoint: webhook.endpoint,
    project: { name: project.name, isDefault: project.isDefault },
    sshKeyId: sshKey.id,
  };
}

export async function keyStatus(key: string, method: string, path: string, body?: unknown): Promise<number> {
  return (await apiKeyRequest(key, method, path, body)).status;
}

export async function webhookIdsWithKey(key: string): Promise<string[]> {
  const response = await apiKeyRequest(key, 'GET', '/api/v1/organizations/webhooks?pageSize=100');
  return parseResponse(response, 200, page(IdBody), 'listing webhooks with an api key').data.map((hook) => hook.id);
}

export async function activeOrganizationIdWithKey(key: string): Promise<string> {
  const response = await apiKeyRequest(key, 'GET', '/api/v1/organizations/active');
  return parseResponse(response, 200, IdBody, 'reading the active organization with an api key').id;
}

export async function expireApiKey(id: string): Promise<void> {
  const rows = await query('UPDATE apikey SET "expiresAt" = now() - interval \'1 minute\' WHERE id = $1', [id]);
  if (rows.rowCount !== 1) throw new Error(`expected to expire one api key, updated ${rows.rowCount ?? 0}`);
}

async function deploymentNickname(id: string): Promise<string> {
  const rows = await query('SELECT nickname FROM "Deployment" WHERE id = $1', [id]);
  const nickname: unknown = rows.rows[0]?.nickname;
  if (typeof nickname !== 'string') throw new Error(`deployment ${id} has no nickname to keep`);
  return nickname;
}

async function query(text: string, values: unknown[]): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    return await client.query(text, values);
  } finally {
    await client.end();
  }
}

async function firstListed<T extends z.ZodType>(
  api: AuthApi,
  path: string,
  item: T,
  name: string,
): Promise<z.infer<T>> {
  const listed = parseResponse(await api.request('GET', path), 200, page(item), `listing the supplier's ${name}`).data;
  const first = listed[0];
  if (first === undefined) throw new Error(`the seeded supplier has no ${name}`);
  return first;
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
