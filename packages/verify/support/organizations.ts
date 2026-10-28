import type { Screen } from 'e2e';
import { expect } from 'e2e';
import { z } from 'zod';
import { type AuthApi, OWNER_EMAIL, OWNER_PASSWORD, requestFailed, signInApi } from './auth.js';

export const SUPPLIER_SECTIONS = 'Zone Management, IPAM, Physical Infrastructure, Catalog, Circuits and BGP';

const OrganizationBody = z.object({ id: z.string(), name: z.string() });
const MembershipBody = z.object({ name: z.string(), role: z.string(), tenantType: z.string() });
const ProjectBody = z.object({ name: z.string(), isDefault: z.boolean() });
const InvitationBody = z.object({ id: z.string() });
const MemberBody = z.object({ id: z.string(), user: z.object({ email: z.string() }) });
const RoleBody = z.object({ id: z.string(), slug: z.string(), isSystem: z.boolean() });

export type Organization = z.infer<typeof OrganizationBody>;
export type Membership = z.infer<typeof MembershipBody>;
export type Project = z.infer<typeof ProjectBody>;

export function freshOrganizationName(label: string): string {
  return `Verify ${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export async function createOrganization(api: AuthApi, label: string): Promise<Organization> {
  const response = await api.request('POST', '/api/v1/organizations', {
    name: freshOrganizationName(label),
    type: 'DemandCustomer',
  });
  return parseResponse(response, 201, OrganizationBody, 'organization creation');
}

export async function setActiveOrganization(api: AuthApi, organizationId: string): Promise<void> {
  const response = await api.request('POST', `/api/v1/organizations/${organizationId}/set-active`, {});
  if (response.status !== 200) throw requestFailed('setting the active organization', response);
}

export async function memberships(api: AuthApi): Promise<Membership[]> {
  const response = await api.request('GET', '/api/v1/organizations?pageSize=100');
  return parseResponse(response, 200, page(MembershipBody), 'listing organizations').data;
}

export async function deploymentProjects(api: AuthApi): Promise<Project[]> {
  const response = await api.request('GET', '/api/v1/deployments/projects?pageSize=100');
  return parseResponse(response, 200, page(ProjectBody), 'listing deployment projects').data;
}

export async function withSupplierMembership(
  api: AuthApi,
  email: string,
  run: (supplier: Organization) => Promise<void>,
): Promise<void> {
  const owner = await ownerApi();
  const supplier = await ownerOrganization(owner);
  const invitation = parseResponse(
    await owner.request('POST', '/api/v1/organizations/invitations', { email, roleId: await memberRoleId(owner) }),
    200,
    InvitationBody,
    'inviting the user to the supplier organization',
  );
  const accepted = await api.request('POST', `/api/v1/users/invitations/${invitation.id}/accept`, {});
  if (accepted.status !== 200) throw requestFailed('accepting the supplier invitation', accepted);
  const leave = async (): Promise<void> => {
    const members = parseResponse(
      await owner.request('GET', `/api/v1/organizations/memberships?pageSize=100&search=${encodeURIComponent(email)}`),
      200,
      page(MemberBody),
      'finding the supplier membership',
    ).data;
    const membership = members.find((member) => member.user.email === email);
    if (!membership) {
      throw new Error(
        `no supplier membership for ${email}; found ${members.map((member) => member.user.email).join(', ') || 'none'}`,
      );
    }
    const removed = await owner.request('DELETE', `/api/v1/organizations/memberships/${membership.id}`);
    if (removed.status !== 200) throw requestFailed('removing the supplier membership', removed);
  };
  try {
    await run(supplier);
  } catch (testFailure) {
    try {
      await leave();
    } catch (cleanupFailure) {
      throw new AggregateError([testFailure, cleanupFailure], 'the test failed and the membership cleanup failed too');
    }
    throw testFailure;
  }
  await leave();
}

export async function submitOrganizationName(screen: Screen, name: string): Promise<void> {
  await screen.getByLabel('Organization Name').fill(name);
  await screen.getByRole('button', 'Create Organization').tap();
}

export async function expectAppShell(screen: Screen): Promise<void> {
  await expect(screen.getByRole('button', 'Organization and account menu')).toBeVisible({ timeout: 30_000 });
}

export async function expectActiveOrganization(screen: Screen, label: string): Promise<void> {
  await expect(screen.getByRole('button', 'Organization and account menu')).toContainText(label, { timeout: 30_000 });
}

export async function openAccountMenu(screen: Screen): Promise<void> {
  await screen.getByRole('button', 'Organization and account menu').tap();
  await expect(screen.getByRole('menu')).toBeVisible();
}

export async function openMembers(screen: Screen, listedEmail: string): Promise<void> {
  await screen.getByRole('link', 'Members').tap();
  await expect(screen.getByText(listedEmail)).toBeVisible({ timeout: 30_000 });
}

export async function switchOrganization(screen: Screen, name: string): Promise<void> {
  await openAccountMenu(screen);
  await screen.getByRole('menuitem', name, { exact: false }).tap();
}

export async function ownerApi(): Promise<AuthApi> {
  const signedIn = await signInApi({ email: OWNER_EMAIL, password: OWNER_PASSWORD });
  if (signedIn.status !== 200) throw requestFailed('owner sign-in', signedIn);
  return signedIn.api;
}

async function ownerOrganization(owner: AuthApi): Promise<Organization> {
  const organization = parseResponse(
    await owner.request('GET', '/api/v1/organizations/active'),
    200,
    OrganizationBody.extend({ tenantType: z.string() }),
    "reading the seeded owner's organization",
  );
  if (organization.tenantType !== 'SupplyCustomer') {
    throw new Error(
      `the seeded owner's organization ${organization.name} is ${organization.tenantType}, not a supplier`,
    );
  }
  return organization;
}

async function memberRoleId(owner: AuthApi): Promise<string> {
  const roles = parseResponse(
    await owner.request('GET', '/api/v1/organizations/roles'),
    200,
    z.array(RoleBody),
    'listing organization roles',
  );
  const member = roles.find((role) => role.slug === 'member' && role.isSystem);
  if (!member) throw new Error(`no system member role; found ${roles.map((role) => role.slug).join(', ') || 'none'}`);
  return member.id;
}

export function page<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item) });
}

export function parseResponse<T extends z.ZodType>(
  response: { status: number; body: unknown },
  status: number,
  schema: T,
  action: string,
): z.infer<T> {
  if (response.status !== status) throw requestFailed(action, response);
  const parsed = schema.safeParse(response.body);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ');
  const received = JSON.stringify(response.body)?.slice(0, 500) ?? String(response.body);
  throw new Error(`${action} returned ${status} with an unexpected body (${issues}): ${received}`);
}
