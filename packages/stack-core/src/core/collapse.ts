// Collapse merges a tenant's co-deployed stacks into one unit: in-set `requires` are wired to the
// provider's exported surface; anything else stays a claim boundary. Nothing is admitted on error.

import { systemClock, type Clock } from './ports.js';
import { buildState } from './reconciler.js';
import {
  parseStack,
  surfaceName,
  type Capability,
  type InputSource,
  type Role,
  type Stack,
  type Step,
} from './schema.js';
import { validateStack } from './validate.js';
import { buildGraph, type StackGraph } from './view.js';

export interface CollapseOptions {
  /** Name for the collapsed unit. Defaults to the sorted source names joined by "+". */
  name?: string;
  clock?: Clock;
}

export interface CollapseResult {
  ok: boolean;
  /** Name of the collapsed unit. */
  name?: string;
  /** The merged Stack the engine would admit (present even on semantic failure, for inspection). */
  collapsed?: Stack;
  /** The generated execution graph — present iff the collapsed graph is executable. */
  graph?: StackGraph;
  errors: string[];
  warnings: string[];
}

/**
 * Collapse multiple stack documents into one. Pure — never throws, never
 * admits; collects every problem. `ok` is true iff the collapsed graph is
 * executable (structurally + semantically valid, acyclic, fully wired).
 */
export function collapseStacks(docs: unknown[], opts: CollapseOptions = {}): CollapseResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(docs) || docs.length === 0) {
    return { ok: false, errors: ['no stacks provided to collapse'], warnings };
  }

  // 1. Structural parse of every part. A bad part makes the whole set unapplicable.
  const parts: Stack[] = [];
  docs.forEach((doc, i) => {
    try {
      parts.push(parseStack(doc));
    } catch (e) {
      errors.push(`stacks[${i}]: structural: ${(e as Error).message}`);
    }
  });
  if (errors.length) return { ok: false, errors, warnings };

  const name = opts.name ?? [...parts.map((p) => p.metadata.name)].sort().join('+');

  // 2. Collision armor — a collapsed unit shares one namespace (roles, variables,
  //    hosts, capabilities, references). Any clash across parts is a hard reject.
  if (new Set(parts.map((p) => p.metadata.tenant)).size > 1) {
    errors.push(
      `collapsed set spans multiple tenants (${[...new Set(parts.map((p) => p.metadata.tenant))].join(', ')}); a collapsed stack is one tenant's ask`,
    );
  }
  if (new Set(parts.map((p) => p.metadata.datacenter)).size > 1) {
    errors.push(
      `collapsed set spans multiple datacenters (${[...new Set(parts.map((p) => p.metadata.datacenter))].join(', ')})`,
    );
  }
  for (const dup of duplicates(parts.map((p) => p.metadata.name))) {
    errors.push(`duplicate source stack "${dup}" in the collapsed set`);
  }

  const roleOwner = new Map<string, string>();
  const varOwner = new Map<string, string>();
  const hostOwner = new Map<string, string>();
  const capOwner = new Map<string, string>();
  const refOwner = new Map<string, string>();
  for (const p of parts) {
    const cn = p.metadata.name;
    for (const r of Object.keys(p.spec.roles)) claim(roleOwner, r, cn, `role "${r}"`, errors);
    for (const v of p.spec.variables ?? []) claim(varOwner, v.name, cn, `variable "${v.name}"`, errors);
    for (const h of p.spec.hosts)
      if (h.rentalId) claim(hostOwner, h.rentalId, cn, `host rentalId "${h.rentalId}"`, errors);
    for (const c of p.spec.capabilities ?? [])
      claim(capOwner, `${c.kind}/${c.name}`, cn, `capability "${c.kind}/${c.name}"`, errors);
    for (const rq of p.spec.requires ?? [])
      claim(refOwner, rq.reference, cn, `requires reference "${rq.reference}"`, errors);
  }
  if (errors.length) return { ok: false, name, errors, warnings };

  // 3. Resolve provider/consumer edges within the set.
  const capByKindName = new Map<string, Capability>();
  for (const p of parts)
    for (const cap of p.spec.capabilities ?? []) capByKindName.set(`${cap.kind}\u0000${cap.name}`, cap);

  const internalRefs = new Set<string>();
  const refExports = new Map<string, Record<string, InputSource>>();
  const refProviderRoles = new Map<string, Set<string>>();
  for (const p of parts) {
    for (const rq of p.spec.requires ?? []) {
      if (!rq.claimRef) continue; // provision:true or bare → not an in-set bind
      const cap = capByKindName.get(`${rq.kind}\u0000${rq.claimRef.name}`);
      if (!cap) continue; // no in-set provider → external claim boundary; leave it
      internalRefs.add(rq.reference);
      refExports.set(rq.reference, cap.exports);
      const roles = new Set<string>();
      for (const src of Object.values(cap.exports)) if (src.kind === 'output') roles.add(src.role);
      refProviderRoles.set(rq.reference, roles);
    }
  }

  // 4. Merge roles, rewriting internally-wired `required` inputs to the provider's
  //    exported surface and threading dependsOn edges so ordering holds.
  const mergedRoles: Record<string, Role> = {};
  for (const p of parts) {
    for (const [roleName, role] of Object.entries(p.spec.roles)) {
      const extraDeps = new Set<string>();
      const rewriteStep = (s: Step): Step => ({
        ...s,
        inputs: s.inputs?.map((inp) => {
          if (inp.from.kind !== 'required' || !internalRefs.has(inp.from.reference)) return inp;
          const exportName = surfaceName(inp.from.path);
          const surface = refExports.get(inp.from.reference)![exportName];
          if (!surface) {
            errors.push(
              `role "${roleName}" step "${s.name}" input "${inp.name}": in-set provider for "${inp.from.reference}" exports no surface "${exportName}"`,
            );
            return inp;
          }
          for (const pr of refProviderRoles.get(inp.from.reference) ?? []) extraDeps.add(pr);
          return { ...inp, from: surface };
        }),
      });
      // Materialize the rewrites FIRST — they populate extraDeps as a side effect,
      // which the dependsOn edges below depend on.
      const steps = role.steps.map(rewriteStep);
      const teardown = role.teardown?.map(rewriteStep);
      const lifecycle = role.lifecycle
        ? (Object.fromEntries(
            Object.entries(role.lifecycle).map(([ev, h]) => [ev, h ? { steps: h.steps.map(rewriteStep) } : h]),
          ) as Role['lifecycle'])
        : undefined;
      const deps = new Set([...(role.dependsOn ?? []), ...extraDeps]);
      deps.delete(roleName);
      mergedRoles[roleName] = {
        ...role,
        steps,
        teardown,
        lifecycle,
        ...(deps.size ? { dependsOn: [...deps] } : {}),
      };
    }
  }

  // 5. Assemble the synthetic collapsed Stack.
  const labels: Record<string, string> = {};
  for (const p of parts) Object.assign(labels, p.metadata.labels ?? {});
  const collapsed: Stack = {
    apiVersion: 'brokkr.io/v1alpha1',
    kind: 'Stack',
    metadata: {
      name,
      tenant: parts[0].metadata.tenant,
      datacenter: parts[0].metadata.datacenter,
      ...(Object.keys(labels).length ? { labels } : {}),
    },
    spec: {
      capabilities: parts.flatMap((p) => p.spec.capabilities ?? []),
      requires: parts.flatMap((p) => (p.spec.requires ?? []).filter((r) => !internalRefs.has(r.reference))),
      hosts: parts.flatMap((p) => p.spec.hosts),
      variables: parts.flatMap((p) => p.spec.variables ?? []),
      roles: mergedRoles,
      ...(parts.every((p) => p.spec.paused) ? { paused: true } : {}),
    },
  };

  if (errors.length) return { ok: false, name, collapsed, errors, warnings };

  // 6. Prove the collapsed graph is executable: structure, then semantics
  //    (acyclic dependsOn, every output/required/variable/topology reference
  //    resolves, host rules hold), then build the graph.
  let parsed: Stack;
  try {
    parsed = parseStack(collapsed);
  } catch (e) {
    errors.push(`collapsed: structural: ${(e as Error).message}`);
    return { ok: false, name, collapsed, errors, warnings };
  }
  const sem = validateStack(parsed);
  warnings.push(...sem.warnings);
  if (!sem.ok) {
    errors.push(...sem.errors);
    return { ok: false, name, collapsed: parsed, errors, warnings };
  }
  let graph: StackGraph;
  try {
    graph = buildGraph(buildState(parsed, opts.clock ?? systemClock));
  } catch (e) {
    errors.push(`collapsed: ${(e as Error).message}`);
    return { ok: false, name, collapsed: parsed, errors, warnings };
  }
  return { ok: true, name, collapsed: parsed, graph, errors, warnings };
}

function claim(owner: Map<string, string>, key: string, comp: string, label: string, errors: string[]): void {
  const prev = owner.get(key);
  if (prev !== undefined && prev !== comp) {
    errors.push(`${label} is defined by both "${prev}" and "${comp}" — collapsed stacks must not collide`);
  } else {
    owner.set(key, comp);
  }
}

function duplicates(items: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const i of items) {
    if (seen.has(i)) dup.add(i);
    seen.add(i);
  }
  return [...dup];
}
