import type { Browser } from '@e2e-dev/web';
import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { generateKeyPairSync } from 'node:crypto';
import { z } from 'zod';
import { type AuthApi, createUser, type TestUser } from './auth.js';
import { createOrganization, type Organization, page, parseResponse, setActiveOrganization } from './organizations.js';

const ProfileBody = z.object({ email: z.string(), firstName: z.string().nullable(), lastName: z.string().nullable() });
const SshKeyBody = z.object({ id: z.string(), name: z.string(), fingerprint: z.string() });
const DeviceBody = z.object({
  id: z.string(),
  name: z.string(),
  specs: z.object({ gpu: z.object({ model: z.string().nullable() }).nullable() }),
});
const ThemeBody = z.object({ mode: z.string().nullable(), color: z.string().nullable() });

export type Profile = z.infer<typeof ProfileBody>;
export type SshKey = z.infer<typeof SshKeyBody>;
export type SshKeyType = 'ssh-ed25519' | 'ecdsa-sha2-nistp256';

export async function createMember(
  label: string,
): Promise<{ user: TestUser; api: AuthApi; organization: Organization }> {
  const { user, api } = await createUser();
  const organization = await createOrganization(api, label);
  await setActiveOrganization(api, organization.id);
  return { user, api, organization };
}

export async function profile(api: AuthApi): Promise<Profile> {
  const response = await api.request('GET', '/api/v1/auth/get-session');
  return parseResponse(response, 200, z.object({ user: ProfileBody }), 'reading the session profile').user;
}

export async function sshKeys(api: AuthApi): Promise<SshKey[]> {
  const response = await api.request('GET', '/api/v1/sshkeys?pageSize=100');
  return parseResponse(response, 200, page(SshKeyBody), 'listing ssh keys').data;
}

export async function addSshKey(api: AuthApi, name: string, key: string): Promise<SshKey> {
  return parseResponse(
    await api.request('POST', '/api/v1/sshkeys', { name, key }),
    201,
    SshKeyBody,
    'adding an ssh key',
  );
}

export async function rentableGpuServer(api: AuthApi): Promise<{ id: string; name: string; gpuModel: string }> {
  const devices = parseResponse(
    await api.request('GET', '/api/v1/inventory?pageSize=100'),
    200,
    page(DeviceBody),
    'listing inventory',
  ).data;
  for (const device of devices) {
    const gpuModel = device.specs.gpu?.model;
    if (gpuModel) return { id: device.id, name: device.name, gpuModel };
  }
  throw new Error(
    `the inventory lists no GPU server to rent; found ${devices.map((d) => d.name).join(', ') || 'none'}`,
  );
}

export function freshSshKey(type: SshKeyType): string {
  const blob =
    type === 'ssh-ed25519'
      ? Buffer.concat([sshString(type), sshString(jwkBytes(generateKeyPairSync('ed25519').publicKey, 'x'))])
      : ecdsaBlob(type);
  return `${type} ${blob.toString('base64')} verify@brokkr.local`;
}

export async function submitSshKey(screen: Screen, name: string, key: string): Promise<void> {
  await screen.getByLabel('Name').fill(name);
  await screen.getByLabel('Key').fill(key);
  await screen.getByRole('button', 'Add SSH Key').tap();
}

export function sshKeyRow(screen: Screen, name: string) {
  return screen.getByRole('row').filter({ hasText: name });
}

export async function deleteSshKeyFromList(screen: Screen, name: string): Promise<void> {
  await sshKeyRow(screen, name).getByRole('link').tap();
  await screen.getByLabel(`Type ${name} to confirm`).fill(name);
  await screen.getByRole('button', 'Delete SSH Key').tap();
}

export async function openSshKeyPicker(screen: Screen): Promise<void> {
  await screen.getByRole('combobox', 'SSH Keys').tap();
  await expect(screen.getByRole('listbox')).toBeVisible();
}

export function documentTheme(browser: Browser): Promise<z.infer<typeof ThemeBody>> {
  return browser
    .evaluate(() => ({
      mode: document.documentElement.getAttribute('data-mode'),
      color: document.documentElement.getAttribute('data-color'),
    }))
    .then((theme) => ThemeBody.parse(theme));
}

export async function backgroundLightness(browser: Browser): Promise<number> {
  const color = await browser.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const channels = z
    .string()
    .parse(color)
    .match(/\d+(\.\d+)?/g)
    ?.slice(0, 3)
    .map(Number);
  if (channels?.length !== 3) throw new Error(`the page background ${color} is not an rgb color`);
  return Math.max(...channels) / 255;
}

function ecdsaBlob(type: SshKeyType): Buffer {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const point = Buffer.concat([Buffer.from([4]), jwkBytes(publicKey, 'x'), jwkBytes(publicKey, 'y')]);
  return Buffer.concat([sshString(type), sshString('nistp256'), sshString(point)]);
}

function jwkBytes(publicKey: ReturnType<typeof generateKeyPairSync>['publicKey'], field: 'x' | 'y'): Buffer {
  const value = publicKey.export({ format: 'jwk' })[field];
  if (typeof value !== 'string') throw new Error(`the generated key has no ${field} coordinate`);
  return Buffer.from(value, 'base64url');
}

function sshString(value: string | Buffer): Buffer {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value;
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
}
