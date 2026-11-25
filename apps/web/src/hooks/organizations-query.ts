/** The organizations of the viewer with the permissions of each. A reader outside React passes the same object to the
 * query client, so it shares the cache entry of the hook. */
export const ORGANIZATIONS_QUERY = {
  queryKey: ['organizations'],
  queryData: { query: { pageSize: 100 } },
};

interface OrganizationsPage {
  data: readonly { id: string; permissions: readonly string[] }[];
}

/** The permission keys that the viewer holds in one organization. `page` is the body of the organizations answer. */
export function organizationPermissions(
  page: OrganizationsPage | undefined,
  organizationId: string | undefined,
): Set<string> {
  return new Set(page?.data.find((organization) => organization.id === organizationId)?.permissions);
}

export function holdsPermission(held: ReadonlySet<string>, resource: string, action: string): boolean {
  return held.has(`${resource}:${action}`);
}
