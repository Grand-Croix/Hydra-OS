/** One configured mapping entry: an external IdP role-claim value to one of the org's internal role ids. */
export interface SsoRoleMappingEntry {
  externalValue: string;
  internalRoleId: string;
}

/** Reads the configured claim, tolerating both an array and a bare string (Entra's shape for a single
 *  value); anything else resolves to no values rather than throwing. */
export function extractClaimValues(userInfo: Record<string, unknown>, claimName: string): string[] {
  const raw = userInfo[claimName];
  if (Array.isArray(raw)) return raw.filter((value): value is string => typeof value === 'string');
  if (typeof raw === 'string') return [raw];
  return [];
}

/** One presented claim value resolved against a configured mapping. */
export interface ResolvedSsoRoleMappingEntry {
  externalValue: string;
  internalRoleId: string;
}

/** Every present claim value that matches a configured mapping, paired with the internal role id it
 *  resolves to; [] when there is nothing to resolve. Shared core for callers needing more than the deduplicated id set. */
export function resolveMappedRoleEntries(
  userInfo: Record<string, unknown>,
  claimName: string | null | undefined,
  mappings: readonly SsoRoleMappingEntry[],
): ResolvedSsoRoleMappingEntry[] {
  if (!claimName) return [];
  const values = extractClaimValues(userInfo, claimName);
  if (values.length === 0) return [];

  const internalRoleIdByExternalValue = new Map(
    mappings.map((mapping) => [mapping.externalValue, mapping.internalRoleId]),
  );
  return values.flatMap((externalValue) => {
    const internalRoleId = internalRoleIdByExternalValue.get(externalValue);
    return internalRoleId ? [{ externalValue, internalRoleId }] : [];
  });
}

/** Every internal role id any present claim value maps to, deduplicated and unordered; [] when there
 *  is nothing to resolve (unconfigured, claim absent, or no value matches a mapping). */
export function resolveMappedRoleIds(
  userInfo: Record<string, unknown>,
  claimName: string | null | undefined,
  mappings: readonly SsoRoleMappingEntry[],
): string[] {
  const entries = resolveMappedRoleEntries(userInfo, claimName, mappings);
  return [...new Set(entries.map((entry) => entry.internalRoleId))];
}
