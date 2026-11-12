import { NotFoundException } from '@nestjs/common';

import type { NetbirdGroup, NetbirdPolicyDetail } from '../schemas';
import type { NetbirdPolicySpec } from './netbird-api.client';

export async function ignoreMissing(deletion: Promise<void>): Promise<void> {
  try {
    await deletion;
  } catch (error) {
    if (error instanceof NotFoundException) return;
    throw error;
  }
}

export function findSharedGroupId(groups: NetbirdGroup[], name: string): string {
  const match = groups.find((g) => g.name === name);
  if (!match) throw new Error(`Shared NetBird group '${name}' not found`);
  return match.id;
}

/** Resolves a comma-separated group name list; names absent from NetBird come back in `missing`. */
export function findSharedGroupIds(groups: NetbirdGroup[], names: string): { ids: string[]; missing: string[] } {
  const wanted = [
    ...new Set(
      names
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
  const ids: string[] = [];
  const missing: string[] = [];
  for (const name of wanted) {
    const match = groups.find((g) => g.name === name);
    if (match) ids.push(match.id);
    else missing.push(name);
  }
  if (ids.length === 0) throw new Error(`No shared NetBird group found for '${names}'`);
  return { ids, missing };
}

type ObjectRef = string | { id: string };

export function refIds(refs: ObjectRef[] | null | undefined): string[] {
  return (refs ?? []).map((ref) => (typeof ref === 'string' ? ref : ref.id)).sort();
}

export function sameIds(live: ObjectRef[] | null | undefined, desired: string[]): boolean {
  return refIds(live).join(',') === [...desired].sort().join(',');
}

export function policyMatchesSpec(live: NetbirdPolicyDetail, spec: NetbirdPolicySpec): boolean {
  const liveRules = live.rules ?? [];
  if (live.name !== spec.name || live.enabled !== spec.enabled || liveRules.length !== spec.rules.length) return false;
  return spec.rules.every((rule, index) => {
    const liveRule = liveRules[index];
    return (
      liveRule !== undefined &&
      liveRule.enabled === rule.enabled &&
      liveRule.action === rule.action &&
      liveRule.bidirectional === rule.bidirectional &&
      liveRule.protocol === rule.protocol &&
      sameIds(liveRule.sources, rule.sources) &&
      sameIds(liveRule.destinations, rule.destinations)
    );
  });
}
