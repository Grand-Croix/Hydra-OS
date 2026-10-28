import { insertParamsIntoPath } from '@ts-rest/core';
import { z } from 'zod';

import { contract, createPaginatedResponseSchema, IpamPrefixSchema } from '@repo/api-client';
import { intToIpv4, ipInCidr, networkBase, parseCidr } from '@repo/utils';

export const PREFIXES_PATH = contract.listPrefixes.path;

export const HubPrefixSchema = IpamPrefixSchema.pick({ id: true, prefix: true, role: true, zoneId: true });
export type HubPrefix = z.infer<typeof HubPrefixSchema>;
export const HubPrefixPageSchema = createPaginatedResponseSchema(HubPrefixSchema);

export const prefixListPagePath = (page: number): string => `${PREFIXES_PATH}?page=${page}&pageSize=100`;

export const containingPrefixesPath = (ip: string): string => `${PREFIXES_PATH}?contains=${ip}&pageSize=100`;

type HubPageAnswer = { code: number; body: unknown } | { error: string };

/** Walks every page of the hub prefix list; on failure returns the answer that broke the walk. */
export async function readAllHubPrefixes<A extends HubPageAnswer>(
  get: (path: string) => Promise<A>,
): Promise<{ prefixes: HubPrefix[] } | { failed: A }> {
  const prefixes: HubPrefix[] = [];
  for (let page = 1; ; page++) {
    const answer = await get(prefixListPagePath(page));
    const parsed = 'code' in answer && answer.code === 200 ? HubPrefixPageSchema.safeParse(answer.body) : null;
    if (!parsed?.success) return { failed: answer };
    prefixes.push(...parsed.data.data);
    if (page >= parsed.data.meta.totalPages) return { prefixes };
  }
}

export const prefixPath = (prefixId: string): string =>
  insertParamsIntoPath({ path: contract.updatePrefix.path, params: { id: prefixId } });

export const dhcpConfigPath = (prefixId: string): string =>
  insertParamsIntoPath({ path: contract.getPrefixDhcpConfig.path, params: { id: prefixId } });

export const bootReadinessPath = (prefixId: string, query: { mac: string; bmcAddress: string | null }): string => {
  const params = new URLSearchParams({ mac: query.mac });
  if (query.bmcAddress) params.set('bmcAddress', query.bmcAddress);
  return `${prefixPath(prefixId)}/boot-readiness?${params.toString()}`;
};

/** Longest-mask hub prefix containing ip: the rule the smoke test and the spoke's iface bind both use. */
export function containingPrefix(prefixes: HubPrefix[], ip: string): HubPrefix | null {
  const hits = prefixes.filter((p) => ipInCidr(ip, p.prefix));
  hits.sort((a, b) => (parseCidr(b.prefix)?.prefix ?? 0) - (parseCidr(a.prefix)?.prefix ?? 0));
  return hits[0] ?? null;
}

/** The NIC's cidr with its host bits cleared, e.g. 172.16.12.60/22 → 172.16.12.0/22. */
export function networkCidr(cidr: string): string | null {
  const parsed = parseCidr(cidr);
  const base = networkBase(cidr);
  return parsed && base !== null ? `${intToIpv4(base)}/${parsed.prefix}` : null;
}
