import type { Locator, Screen } from 'e2e';
import { expect } from 'e2e';
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import pg from 'pg';
import { z } from 'zod';
import { freshSshKey } from './account.js';
import { type AuthApi, createUser, delay, requestFailed, type TestUser } from './auth.js';
import {
  createOrganization,
  freshOrganizationName,
  type Organization,
  ownerApi,
  page,
  parseResponse,
  setActiveOrganization,
} from './organizations.js';

const LayerOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  relations: z.array(z.object({ relatedOptionValue: z.string(), type: z.string() })),
});
const LayerSchema = z.object({ slug: z.string(), name: z.string(), options: z.array(LayerOptionSchema) });

const ListingSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  stockStatus: z.string(),
  specs: z.object({ gpu: z.object({ model: z.string().nullable() }) }),
});
const DiskLayoutSchema = z.object({
  config: z.string(),
  format: z.string(),
  mountpoint: z.string(),
  diskType: z.string(),
  disks: z.array(z.string()),
});
const ListingSchema = z.object({
  id: z.string(),
  name: z.string(),
  specs: z.object({ gpu: z.object({ model: z.string().nullable() }) }),
  availableBaseLayers: z.array(z.object({ slug: z.string(), name: z.string() })),
  availableComponentLayersByBase: z.record(z.string(), z.array(LayerSchema)),
  defaultDiskLayouts: z.array(DiskLayoutSchema),
});

const ProjectSchema = z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() });
const DeploymentSchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  status: z.object({ value: z.string(), label: z.string() }),
  customer: z.object({ deviceName: z.string() }),
  project: z.object({ id: z.string(), name: z.string() }),
  specs: z.object({ operating_system: z.string().nullable().optional() }),
  sshKeys: z.array(z.object({ id: z.string(), name: z.string() })),
  appliedLayers: z.array(z.object({ slug: z.string(), kind: z.string() })),
});
const AcceptedSchema = z.object({ success: z.literal(true), jobId: z.string().uuid() });
const StoredRequestSchema = z.object({
  request: z.object({
    deploymentName: z.string(),
    operatingSystemSlug: z.string(),
    sshKeyIds: z.array(z.string()),
    projectId: z.string().optional(),
    diskLayouts: z.array(z.object({ mountpoint: z.string(), format: z.string(), disks: z.array(z.string()) })),
    customizations: z.array(z.string()).nullable(),
    cloudInit: z.string().nullable(),
  }),
});
const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';
const SERVER_WAIT_MS = 180_000;
const LOCK_STALE_MS = 300_000;
const UNREADABLE_GRACE_MS = 5_000;

export type Deployment = z.infer<typeof DeploymentSchema>;
export type Listing = z.infer<typeof ListingSchema>;
export type ListingSummary = z.infer<typeof ListingSummarySchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type DiskLayout = z.infer<typeof DiskLayoutSchema> & { wipe: boolean };
export type StoredRequest = z.infer<typeof StoredRequestSchema>['request'];

export interface DeployTenant {
  user: TestUser;
  api: AuthApi;
  organization: Organization;
}

export interface DeployRequest {
  deploymentName: string;
  operatingSystem: string;
  sshKeyIds: string[];
  projectId: string;
  diskLayouts: DiskLayout[];
  cloudInit: string | null;
  customizations: Record<string, string | string[]> | null;
}

export async function createDeployTenant(label: string): Promise<DeployTenant> {
  const { user, api } = await createUser();
  const organization = await createOrganization(api, label);
  await setActiveOrganization(api, organization.id);
  return { user, api, organization };
}

export async function offeredListings(api: AuthApi): Promise<ListingSummary[]> {
  const response = await api.request('GET', '/api/v1/inventory?pageSize=100');
  return parseResponse(response, 200, page(ListingSummarySchema), 'listing the inventory').data;
}

async function onDemandGpuServers(api: AuthApi): Promise<ListingSummary[]> {
  return (await offeredListings(api)).filter(
    (candidate) => candidate.stockStatus === 'on demand' && candidate.specs.gpu.model,
  );
}

export async function onDemandGpuServer(api: AuthApi): Promise<ListingSummary> {
  const offered = await onDemandGpuServers(api);
  const device = offered[0];
  if (!device) {
    const all = await offeredListings(api);
    throw new Error(
      `the inventory offers no GPU server on demand; found ${all.map((d) => `${d.name}:${d.stockStatus}`).join(', ') || 'none'}`,
    );
  }
  return device;
}

// The runner spreads test files across workers over four shared nodes, so each test locks the node it takes.
export async function withServer<T>(
  api: AuthApi,
  run: (device: ListingSummary, detail: Listing) => Promise<T>,
): Promise<T> {
  const claimed = await claimServer(api);
  try {
    const response = await api.request('GET', `/api/v1/inventory/${claimed.device.id}`);
    if (response.status !== 200) throw new Error(`listing ${claimed.device.name} answered ${response.status}`);
    return await run(claimed.device, ListingSchema.parse(response.body));
  } finally {
    claimed.release();
  }
}

export async function acrossFreeServers<T>(
  api: AuthApi,
  run: (device: ListingSummary, detail: Listing) => Promise<T>,
): Promise<T> {
  const failures: unknown[] = [];
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withServer(api, run);
    } catch (failure) {
      // 409 as well as 404: a concurrent reservation on the same node trips its unique index before the listing lookup does.
      if (!(failure instanceof Error) || !/not found|already exists/i.test(failure.message)) throw failure;
      failures.push(failure);
    }
  }
  throw new AggregateError(failures, 'every GPU server on demand was taken while the test ran');
}

async function claimServer(api: AuthApi): Promise<{ device: ListingSummary; release: () => void }> {
  const deadline = Date.now() + SERVER_WAIT_MS;
  for (;;) {
    for (const device of await onDemandGpuServers(api)) {
      const release = tryLock(device.id);
      if (release) return { device, release };
    }
    if (Date.now() > deadline) throw new Error('no GPU server on demand became free before the deadline');
    await delay(1_000);
  }
}

function tryLock(deviceId: string): (() => void) | null {
  const path = `${tmpdir()}/verify-deploy-${deviceId}.lock`;
  if (!createExclusive(path)) {
    const owner = lockOwner(path);
    if (owner === null || processAlive(owner) || !reap(path, owner)) return null;
  }
  return () => {
    try {
      rmSync(path, { force: true });
    } catch {
      // the node is free once the test ends either way
    }
  };
}

// `flag: 'wx'` is the only exclusive primitive here; `rename` would succeed for every racer.
function createExclusive(path: string): boolean {
  try {
    writeFileSync(path, String(process.pid), { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

// A lock is abandoned once its worker is gone, or once it is older than any test can run.
function lockOwner(path: string): number | null {
  try {
    const age = Date.now() - statSync(path).mtimeMs;
    if (age > LOCK_STALE_MS) return 0;
    const owner = Number(readFileSync(path, 'utf8').trim());
    if (Number.isInteger(owner) && owner > 0) return owner;
    // Unreadable content is either a mid-write or a corrupt file; grace it briefly, then treat it as abandoned.
    return age > UNREADABLE_GRACE_MS ? 0 : null;
  } catch {
    return 0;
  }
}

// A reaper lock keyed on the dead owner makes exactly one worker reap it; the owner check keeps a fresh lock safe.
function reap(path: string, deadOwner: number): boolean {
  const reaper = `${path}.reaper.${deadOwner}`;
  if (!createExclusive(reaper)) return false;
  try {
    if (lockOwner(path) !== deadOwner) return false;
    rmSync(path, { force: true });
    return createExclusive(path);
  } catch {
    return false;
  } finally {
    rmSync(reaper, { force: true });
  }
}

function processAlive(pid: number): boolean {
  if (pid === 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function listing(api: AuthApi, deviceId: string): Promise<Listing> {
  const response = await api.request('GET', `/api/v1/inventory/${deviceId}`);
  return parseResponse(response, 200, ListingSchema, `reading listing ${deviceId}`);
}

export async function listingStatus(api: AuthApi, deviceId: string): Promise<number> {
  return (await api.request('GET', `/api/v1/inventory/${deviceId}`)).status;
}

export async function projects(api: AuthApi): Promise<Project[]> {
  const response = await api.request('GET', '/api/v1/deployments/projects?pageSize=100');
  return parseResponse(response, 200, page(ProjectSchema), 'listing deployment projects').data;
}

export async function defaultProject(api: AuthApi): Promise<Project> {
  const listed = await projects(api);
  const project = listed.find((candidate) => candidate.isDefault);
  if (!project)
    throw new Error(
      `the organization has no default project; found ${joined(listed.map((candidate) => candidate.name))}`,
    );
  return project;
}

export async function createProject(api: AuthApi, name: string): Promise<Project> {
  return parseResponse(
    await api.request('POST', '/api/v1/deployments/projects', { name }),
    201,
    ProjectSchema,
    `creating the project ${name}`,
  );
}

export async function deployments(api: AuthApi): Promise<Deployment[]> {
  const response = await api.request('GET', '/api/v1/deployments?pageSize=100');
  return parseResponse(response, 200, page(DeploymentSchema), 'listing deployments').data;
}

export async function deployedNamed(api: AuthApi, name: string): Promise<Deployment> {
  const listed = await deployments(api);
  const deployment = listed.find((candidate) => candidate.customer.deviceName === name);
  if (!deployment)
    throw new Error(`no deployment named ${name}; found ${joined(listed.map((d) => d.customer.deviceName))}`);
  return deployment;
}

export async function addSshKey(api: AuthApi, name: string): Promise<string> {
  const created = parseResponse(
    await api.request('POST', '/api/v1/sshkeys', { name, key: freshSshKey('ssh-ed25519') }),
    201,
    z.object({ id: z.string() }),
    `adding the ssh key ${name}`,
  );
  return created.id;
}

async function sshKeyId(api: AuthApi, name: string): Promise<string> {
  const response = await api.request('GET', '/api/v1/sshkeys/organization?pageSize=100');
  const listed = parseResponse(
    response,
    200,
    page(z.object({ id: z.string(), name: z.string() })),
    'listing ssh keys',
  ).data;
  const key = listed.find((candidate) => candidate.name === name);
  if (!key)
    throw new Error(
      `the organization has no ssh key named ${name}; found ${joined(listed.map((candidate) => candidate.name))}`,
    );
  return key.id;
}

export async function provision(
  api: AuthApi,
  deviceId: string,
  request: DeployRequest,
): Promise<{ status: number; body: unknown }> {
  return api.request('PATCH', `/api/v1/inventory/${deviceId}/provision`, request);
}

export function accepted(response: { status: number; body: unknown }): string {
  if (response.status !== 200) throw requestFailed('a valid deploy', response);
  const parsed = AcceptedSchema.safeParse(response.body);
  if (!parsed.success) throw new Error(`the deploy was accepted without a job: ${JSON.stringify(response.body)}`);
  return parsed.data.jobId;
}

export function refusal(response: { status: number; body: unknown }): { status: number; message: string } {
  if (response.status === 200) throw new Error('the deploy was accepted but should have been refused');
  return { status: response.status, message: errorMessage(response.body) };
}

// A sibling verification can reserve the node between picking it and posting, so retry the refusal on the next free one.
export async function refusedOnFreeServer(
  api: AuthApi,
  build: (detail: Listing) => Promise<DeployRequest>,
  post: (deviceId: string, request: DeployRequest) => Promise<{ status: number; body: unknown }>,
): Promise<{ status: number; message: string }> {
  const failures: unknown[] = [];
  for (const device of await onDemandGpuServers(api)) {
    const response = await api.request('GET', `/api/v1/inventory/${device.id}`);
    if (response.status !== 200) continue;
    const detail = ListingSchema.parse(response.body);
    const answer = await post(device.id, await build(detail));
    if (answer.status === 404 || answer.status === 409) {
      failures.push(new Error(`${device.name} was taken before the refusal: ${answer.status}`));
      continue;
    }
    return refusal(answer);
  }
  throw new AggregateError(failures, 'every GPU server on demand was taken while the test ran');
}

function errorMessage(body: unknown): string {
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = body.message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.map(String).join('; ');
  }
  return JSON.stringify(body) ?? 'no body';
}

export function cloudInitFor(label: string): string {
  return `hostname: ${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}\nruncmd:\n  - echo ${label}\n`;
}

export function operatingSystemWithLayers(detail: Listing): string {
  const base = detail.availableBaseLayers.find(
    (candidate) => (detail.availableComponentLayersByBase[candidate.slug] ?? []).length > 0,
  );
  if (!base)
    throw new Error(
      `no operating system offers customization layers; found ${joined(detail.availableBaseLayers.map((base) => base.name))}`,
    );
  return base.slug;
}

export function layerOptions(detail: Listing, base: string, slug: string): string[] {
  return layerOptionList(detail, base, slug).map((option) => option.value);
}

export function layerLabels(detail: Listing, base: string, slug: string): string[] {
  return layerOptionList(detail, base, slug).map((option) => option.label);
}

function layerOptionList(detail: Listing, base: string, slug: string): Array<{ value: string; label: string }> {
  return (detail.availableComponentLayersByBase[base] ?? []).find((layer) => layer.slug === slug)?.options ?? [];
}

export function requiredDrivers(detail: Listing, base: string, cuda: string): string[] {
  const option = (detail.availableComponentLayersByBase[base] ?? [])
    .flatMap((layer) => layer.options)
    .find((candidate) => candidate.value === cuda);
  return (option?.relations ?? [])
    .filter((relation) => relation.type === 'REQUIRES')
    .map((relation) => relation.relatedOptionValue);
}

export async function requestFor(
  tenant: DeployTenant,
  detail: Listing,
  sshKeyName: string,
  overrides: Partial<DeployRequest> = {},
): Promise<DeployRequest> {
  const name = overrides.deploymentName ?? freshOrganizationName('deploy');
  return {
    deploymentName: name,
    operatingSystem: operatingSystemWithLayers(detail),
    sshKeyIds: [await sshKeyId(tenant.api, sshKeyName)],
    projectId: (await defaultProject(tenant.api)).id,
    diskLayouts: detail.defaultDiskLayouts.map((layout) => ({ ...layout, wipe: true })),
    cloudInit: cloudInitFor(name),
    customizations: null,
    ...overrides,
  };
}

export async function releaseDeploymentOf(deploymentId: string): Promise<void> {
  const owner = await ownerApi();
  const pending = await owner.request('GET', '/api/v1/plugins/operator-hub/provision-approvals?pageSize=100');
  const approvals = parseResponse(
    pending,
    200,
    page(z.object({ lifecycleJobId: z.string(), deploymentId: z.string(), status: z.string() })),
    'listing pending deploy approvals',
  ).data;
  const approval = approvals.find(
    (candidate) => candidate.deploymentId === deploymentId && candidate.status === 'PENDING',
  );
  if (!approval) return;
  const rejected = await owner.request(
    'POST',
    `/api/v1/plugins/operator-hub/provision-approvals/${approval.lifecycleJobId}/reject`,
    { reason: 'verify deploy cleanup' },
  );
  if (rejected.status === 200 || rejected.status === 404) return;
  throw requestFailed('rejecting the parked deploy', rejected);
}

// No public endpoint returns the cloud-init or the chosen disk layout, and the job payload stores the request verbatim.
export async function storedRequest(jobId: string): Promise<StoredRequest> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query('SELECT payload FROM "LifecycleJob" WHERE id = $1', [jobId]);
    if (result.rowCount !== 1)
      throw new Error(`expected one lifecycle job for ${jobId}, found ${result.rowCount ?? 0}`);
    const parsed = StoredRequestSchema.safeParse(result.rows[0]?.payload);
    if (!parsed.success) {
      throw new Error(
        `lifecycle job ${jobId} carries no provision request: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`,
      );
    }
    return parsed.data.request;
  } finally {
    await client.end();
  }
}

export function decodedCloudInit(request: StoredRequest): unknown {
  if (!request.cloudInit) return null;
  return JSON.parse(Buffer.from(request.cloudInit, 'base64').toString('utf8'));
}

export function operatingSystemPicker(screen: Screen): Locator {
  return screen.getByRole('combobox', 'Operating System');
}

export function sshKeyPicker(screen: Screen): Locator {
  return screen.getByRole('combobox', 'SSH Keys');
}

export function projectPicker(screen: Screen): Locator {
  return screen.getByRole('combobox', 'Project');
}

export function layerPicker(screen: Screen, layerName: string): Locator {
  return screen.getByRole('combobox', layerName);
}

export async function pickOption(screen: Screen, control: Locator, option: string | RegExp): Promise<void> {
  await control.tap();
  await expect(screen.getByRole('listbox')).toBeVisible();
  await screen.getByRole('option', option).tap();
}

export function named(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

export async function optionLabels(screen: Screen, control: Locator): Promise<string[]> {
  await control.tap();
  await expect(screen.getByRole('listbox')).toBeVisible();
  const labels = (await screen.getByRole('option').allTextContents()).map((label) => label.trim());
  await screen.getByRole('listbox').press('Escape');
  return labels;
}

export async function submitDeploy(screen: Screen): Promise<void> {
  await screen.getByRole('button', 'Provision').tap();
}

export function deployRow(screen: Screen, name: string): Locator {
  return screen.getByRole('row').filter({ hasText: name });
}

function joined(values: readonly (string | null | undefined)[]): string {
  return values.filter((value): value is string => typeof value === 'string' && value.length > 0).join(', ') || 'none';
}
