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

type ObjectRef = string | { id: string };

export function refIds(refs: ObjectRef[] | null | undefined): string[] {
  return (refs ?? []).map((ref) => (typeof ref === 'string' ? ref : ref.id)).sort();
}

function sameIds(live: ObjectRef[] | null | undefined, desired: string[]): boolean {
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
