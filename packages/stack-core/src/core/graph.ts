// Role ordering — "topologically sort dependsOn". Pure graph utilities over
// spec.roles, shared by the validator (cycle detection) and the reconciler (dispatch order).

import type { Role } from './schema.js';

/**
 * Kahn topological sort of the role dependency graph. Returns roles in an order
 * where every role appears after all of its `dependsOn`. Throws if the graph
 * contains a cycle (which the validator surfaces as a semantic error).
 */
export function topoSortRoles(roles: Record<string, Role>): string[] {
  const names = Object.keys(roles);
  const indegree = new Map<string, number>(names.map((n) => [n, 0]));
  const dependents = new Map<string, string[]>(names.map((n) => [n, []]));

  for (const [name, role] of Object.entries(roles)) {
    for (const dep of role.dependsOn ?? []) {
      if (!indegree.has(dep)) continue; // unknown deps are reported separately by the validator
      indegree.set(name, (indegree.get(name) ?? 0) + 1);
      dependents.get(dep)!.push(name);
    }
  }

  // Stable: process ready roles in declaration order for deterministic output.
  const ready = names.filter((n) => (indegree.get(n) ?? 0) === 0);
  const order: string[] = [];
  while (ready.length > 0) {
    const n = ready.shift()!;
    order.push(n);
    for (const m of dependents.get(n)!) {
      const d = (indegree.get(m) ?? 0) - 1;
      indegree.set(m, d);
      if (d === 0) ready.push(m);
    }
  }

  if (order.length !== names.length) {
    const stuck = names.filter((n) => !order.includes(n));
    throw new Error(`roles dependency graph has a cycle involving: ${stuck.join(', ')}`);
  }
  return order;
}

/** The set of roles a given role transitively depends on. */
export function transitiveDeps(roles: Record<string, Role>, role: string): Set<string> {
  const out = new Set<string>();
  const stack = [...(roles[role]?.dependsOn ?? [])];
  while (stack.length > 0) {
    const dep = stack.pop()!;
    if (out.has(dep)) continue;
    out.add(dep);
    stack.push(...(roles[dep]?.dependsOn ?? []));
  }
  return out;
}
