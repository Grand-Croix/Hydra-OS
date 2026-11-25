import { NotFoundException } from '@nestjs/common';

import type { NetbirdGroup, NetbirdNetworkResource, NetbirdPolicyDetail } from '../schemas';
import type { NetbirdNetworkResourceSpec, NetbirdPolicySpec } from './netbird-api.client';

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
  if (ids.length === 0) throw new Error(`No shared NetBird support group found: none of '${names}' exists`);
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

export function droppedPolicyGroups(saved: NetbirdPolicyDetail, spec: NetbirdPolicySpec): string[] {
  const savedRules = saved.rules ?? [];
  const dropped = spec.rules.flatMap((rule, index) => {
    const sources = new Set(refIds(savedRules[index]?.sources));
    const destinations = new Set(refIds(savedRules[index]?.destinations));
    return [
      ...rule.sources.filter((id) => !sources.has(id)),
      ...rule.destinations.filter((id) => !destinations.has(id)),
    ];
  });
  return [...new Set(dropped)];
}

type ResourceFieldCheck = (live: NetbirdNetworkResource, spec: NetbirdNetworkResourceSpec) => boolean;

const resourceFieldChecks = {
  name: (live, spec) => live.name === spec.name,
  description: (live, spec) => (live.description ?? undefined) === spec.description,
  address: (live, spec) => live.address === spec.address,
  enabled: (live, spec) => (live.enabled ?? true) === spec.enabled,
  groups: (live, spec) => sameIds(live.groups, spec.groups),
} satisfies Record<keyof NetbirdNetworkResourceSpec, ResourceFieldCheck>;

export function resourceMatchesSpec(live: NetbirdNetworkResource, spec: NetbirdNetworkResourceSpec): boolean {
  return Object.values(resourceFieldChecks).every((check) => check(live, spec));
}
