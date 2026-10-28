import type { App, Locator, Screen, Secret } from 'e2e';
import { expect } from 'e2e';
import { z } from 'zod';
import { type AuthApi, createUser, requestFailed, signIn, type TestUser } from './auth.js';
import {
  createOrganization,
  expectAppShell,
  type Organization,
  page,
  parseResponse,
  setActiveOrganization,
} from './organizations.js';

const PermissionBody = z.object({ resource: z.string(), action: z.string() });
const RoleBody = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  isSystem: z.boolean(),
  isOwnerCapable: z.boolean(),
  rolePermissions: z.array(z.object({ permission: PermissionBody })),
});
const InvitationBody = z.object({ id: z.string() });
const MemberBody = z.object({ id: z.string(), role: z.string(), user: z.object({ email: z.string() }) });
const OrganizationAccessBody = z.object({ id: z.string(), permissions: z.array(z.string()) });

export type Role = z.infer<typeof RoleBody>;
export type Member = z.infer<typeof MemberBody>;
export type SystemRoleSlug = 'owner' | 'admin' | 'member';

export interface Teammate {
  user: TestUser;
  api: AuthApi;
}

export interface Team {
  owner: Teammate;
  organization: Organization;
}

export async function createTeam(label: string): Promise<Team> {
  const owner = await createUser();
  const organization = await createOrganization(owner.api, label);
  await setActiveOrganization(owner.api, organization.id);
  return { owner, organization };
}

export async function addTeammate(team: Team, roleId: string): Promise<Teammate> {
  const teammate = await createUser();
  const invitationId = await inviteMember(team.owner.api, teammate.user.email, roleId);
  const accepted = await teammate.api.request('POST', `/api/v1/users/invitations/${invitationId}/accept`, {});
  if (accepted.status !== 200) throw requestFailed('accepting the invitation', accepted);
  await setActiveOrganization(teammate.api, team.organization.id);
  return teammate;
}

export async function inviteMember(api: AuthApi, email: string, roleId: string): Promise<string> {
  const response = await api.request('POST', '/api/v1/organizations/invitations', { email, roleId });
  return parseResponse(response, 200, InvitationBody, 'inviting a member').id;
}

export async function listRoles(api: AuthApi): Promise<Role[]> {
  const response = await api.request('GET', '/api/v1/organizations/roles');
  return parseResponse(response, 200, z.array(RoleBody), 'listing roles');
}

export async function systemRole(api: AuthApi, slug: SystemRoleSlug): Promise<Role> {
  const roles = await listRoles(api);
  const role = roles.find((candidate) => candidate.isSystem && candidate.slug === slug);
  if (!role) throw new Error(`no system ${slug} role; found ${roles.map((candidate) => candidate.slug).join(', ')}`);
  return role;
}

export async function permissionCatalog(api: AuthApi): Promise<string[]> {
  const response = await api.request('GET', '/api/v1/organizations/permissions');
  const permissions = parseResponse(response, 200, z.array(PermissionBody), 'listing the permission catalog');
  return permissions.map(({ resource, action }) => `${resource}:${action}`);
}

export function rolePermissions(role: Role): string[] {
  return role.rolePermissions.map(({ permission }) => `${permission.resource}:${permission.action}`);
}

export function freshRoleName(label: string): string {
  return `Verify ${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function slugOf(name: string): string {
  return name.toLowerCase().replace(/\s+/g, '-');
}

export async function createCustomRole(api: AuthApi, label: string, permissions: string[]): Promise<Role> {
  const name = freshRoleName(label);
  const response = await api.request('POST', '/api/v1/organizations/roles', { name, slug: slugOf(name), permissions });
  return parseResponse(response, 201, RoleBody, 'creating a custom role');
}

export async function findRole(api: AuthApi, name: string): Promise<Role | undefined> {
  return (await listRoles(api)).find((role) => role.name === name);
}

export async function assignRole(api: AuthApi, memberId: string, roleId: string): Promise<void> {
  const response = await api.request('PATCH', `/api/v1/organizations/memberships/${memberId}/role-assignment`, {
    roleId,
  });
  if (response.status !== 200) throw requestFailed('assigning a role', response);
}

export async function findMember(api: AuthApi, email: string): Promise<Member> {
  const response = await api.request(
    'GET',
    `/api/v1/organizations/memberships?pageSize=100&search=${encodeURIComponent(email)}`,
  );
  const members = parseResponse(response, 200, page(MemberBody), 'listing members').data;
  const member = members.find((candidate) => candidate.user.email === email);
  if (!member) throw new Error(`no membership for ${email}; found ${members.map((m) => m.user.email).join(', ')}`);
  return member;
}

export async function permissionsIn(api: AuthApi, organizationId: string): Promise<string[]> {
  const response = await api.request('GET', '/api/v1/organizations?pageSize=100');
  const organizations = parseResponse(response, 200, page(OrganizationAccessBody), 'listing organizations').data;
  const organization = organizations.find((candidate) => candidate.id === organizationId);
  if (!organization) throw new Error(`not a member of organization ${organizationId}`);
  return [...organization.permissions].sort();
}

export async function statusOf(api: AuthApi, method: string, path: string, body?: unknown): Promise<number> {
  return (await api.request(method, path, body)).status;
}

export async function signInToApp(app: App, screen: Screen, email: string, password: Secret): Promise<void> {
  await signIn(app, screen, email, password);
  await expectAppShell(screen);
}

export function memberRow(screen: Screen, email: string): Locator {
  return screen.getByRole('row').filter({ hasText: email });
}

export async function openMembersPage(app: App, screen: Screen, listedEmail: string): Promise<void> {
  await app.open('/organizations/members');
  await expect(memberRow(screen, listedEmail)).toBeVisible({ timeout: 30_000 });
}

export async function openRolesPage(app: App, screen: Screen): Promise<void> {
  await app.open('/organizations/roles');
  await expect(screen.getByRole('heading', 'Roles & Permissions')).toBeVisible({ timeout: 30_000 });
}

export function permissionCheckbox(screen: Screen, resource: string, action: string): Locator {
  return screen.getByRole('region', resource).getByRole('checkbox', action);
}

export async function chooseOption(screen: Screen, select: Locator, option: string): Promise<void> {
  await select.tap();
  await screen.getByRole('option', option).tap();
}

export async function roleOptions(screen: Screen, select: Locator): Promise<string[]> {
  await select.tap();
  await expect(screen.getByRole('listbox')).toBeVisible();
  const options = await screen.getByRole('option').allTextContents();
  await screen.getByRole('listbox').press('Escape');
  return options.map((option) => option.trim());
}
