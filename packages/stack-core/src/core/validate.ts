// Semantic validation — the interpreter pass.
//
// Structure has already been checked by ./schema.ts (zod). This pass enforces
// the rules that structural types cannot express, exactly as enumerated in
// stack.ts and STACK-ARCHITECTURE.md:
//   - host rentalId XOR provisionCount (+ profile required for provisionCount)
//   - topologyConstraints only on provisionCount groups
//   - host.roles ⊆ keys(spec.roles)
//   - variable value XOR from
//   - requires: provision XOR claimRef/spec
//   - dependsOn references exist and are acyclic
//   - output sources resolve to a declared role/step/output
//   - required sources resolve to a declared requires reference
//   - capability exports resolve to declared step outputs
//   - network-scoped topology properties carry a `network`
//
// "Both must pass before reconciliation begins" — the engine refuses to admit a
// Stack that fails here.

import { topoSortRoles } from './graph.js';
import type { InputSource, Role, Stack, Step, TopologyProperty } from './schema.js';

const NETWORK_SCOPED_PROPERTIES: ReadonlySet<TopologyProperty> = new Set([
  'nic',
  'networkIp',
  'networkNumaNode',
  'rdma',
  'mtu',
]);

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  /** Non-fatal config smells (e.g. a role with steps but no host bound to it). */
  warnings: string[];
}

export class StackValidationError extends Error {
  readonly errors: string[];
  constructor(name: string, errors: string[]) {
    super(`Stack "${name}" failed semantic validation:\n  - ${errors.join('\n  - ')}`);
    this.name = 'StackValidationError';
    this.errors = errors;
  }
}

/** Run every semantic check. Pure — never throws; collects all problems. */
export function validateStack(c: Stack): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const roleNames = new Set(Object.keys(c.spec.roles));
  const boundRoles = new Set(c.spec.hosts.flatMap((h) => h.roles));
  const variableNames = new Set((c.spec.variables ?? []).map((v) => v.name));
  const requireRefs = new Set((c.spec.requires ?? []).map((r) => r.reference));

  // An index of declared (role, step, output) triples for output resolution.
  const declaredOutputs = new Set<string>();
  for (const [roleName, role] of Object.entries(c.spec.roles)) {
    for (const step of allStepsOfRole(role)) {
      for (const out of step.outputs ?? []) {
        declaredOutputs.add(outputKey(roleName, step.name, out.name));
      }
    }
  }

  // --- hosts -----------------------------------------------------------------
  c.spec.hosts.forEach((host, i) => {
    const where = `hosts[${i}]`;
    const hasRental = host.rentalId !== undefined;
    const hasCount = host.provisionCount !== undefined;
    if (hasRental === hasCount) {
      errors.push(`${where}: exactly one of rentalId or provisionCount is required (mutually exclusive)`);
    }
    if (hasCount && host.profile === undefined) {
      errors.push(`${where}: provisionCount requires a profile`);
    }
    if (host.topologyConstraints && host.topologyConstraints.length > 0 && !hasCount) {
      errors.push(`${where}: topologyConstraints are only valid on provisionCount groups`);
    }
    host.roles.forEach((r) => {
      if (!roleNames.has(r)) errors.push(`${where}.roles: "${r}" is not a declared role`);
    });
  });

  // --- variables (value XOR from) -------------------------------------------
  (c.spec.variables ?? []).forEach((v, i) => {
    const hasValue = v.value !== undefined;
    const hasFrom = v.from !== undefined;
    if (hasValue === hasFrom) {
      errors.push(`variables[${i}] ("${v.name}"): exactly one of value or from is required`);
    }
    if (v.from) validateInputSource(v.from, `variables[${i}].from`, ctx(), errors);
  });

  // --- requires (provision XOR claimRef/spec) -------------------------------
  (c.spec.requires ?? []).forEach((r, i) => {
    const where = `requires[${i}] ("${r.reference}")`;
    if (r.provision === true) {
      if (!r.spec) errors.push(`${where}: provision: true requires a spec`);
      if (r.claimRef) errors.push(`${where}: provision: true forbids claimRef`);
    } else {
      if (!r.claimRef) errors.push(`${where}: provision: false (default) requires a claimRef`);
      if (r.spec) errors.push(`${where}: provision: false forbids spec`);
    }
  });

  // --- roles: steps, teardown, lifecycle inputs -----------------------------
  for (const [roleName, role] of Object.entries(c.spec.roles)) {
    (role.dependsOn ?? []).forEach((dep) => {
      if (!roleNames.has(dep)) errors.push(`roles.${roleName}.dependsOn: "${dep}" is not a declared role`);
    });
    if (!boundRoles.has(roleName)) {
      warnings.push(
        `roles.${roleName}: declares steps but no host binds this role — its steps will never run (the role is vacuously Fulfilled)`,
      );
    }
    validateStepList(role.steps, `roles.${roleName}.steps`, ctx(), errors);
    if (role.teardown) validateStepList(role.teardown, `roles.${roleName}.teardown`, ctx(), errors);
    if (role.lifecycle) {
      for (const [event, handler] of Object.entries(role.lifecycle)) {
        if (handler) validateStepList(handler.steps, `roles.${roleName}.lifecycle.${event}.steps`, ctx(), errors);
      }
    }
  }

  // --- capability exports ----------------------------------------------------
  (c.spec.capabilities ?? []).forEach((cap, i) => {
    for (const [surface, source] of Object.entries(cap.exports)) {
      validateInputSource(source, `capabilities[${i}].exports.${surface}`, ctx(), errors);
    }
  });

  // --- dependsOn acyclicity (delegated to the topo sorter) ------------------
  try {
    topoSortRoles(c.spec.roles);
  } catch (e) {
    errors.push((e as Error).message);
  }

  function ctx() {
    return { roleNames, variableNames, requireRefs, declaredOutputs, hasStackImage: c.metadata.image !== undefined };
  }

  return { ok: errors.length === 0, errors, warnings };
}

/** Convenience: validate and throw a typed error on failure. */
export function assertValidStack(c: Stack): void {
  const result = validateStack(c);
  if (!result.ok) throw new StackValidationError(c.metadata.name, result.errors);
}

// --- helpers -----------------------------------------------------------------

interface SemanticCtx {
  roleNames: Set<string>;
  variableNames: Set<string>;
  requireRefs: Set<string>;
  declaredOutputs: Set<string>;
  /** True when the stack was loaded from an OCI image (metadata.image set). */
  hasStackImage: boolean;
}

function validateStepList(steps: Step[], where: string, c: SemanticCtx, errors: string[]): void {
  const seen = new Set<string>();
  steps.forEach((step, i) => {
    if (seen.has(step.name)) errors.push(`${where}[${i}]: duplicate step name "${step.name}"`);
    seen.add(step.name);
    // `path:` self-references the stack's own OCI image, so it's only meaningful
    // when the stack was packaged + loaded from one (metadata.image stamped).
    if (step.path !== undefined && !c.hasStackImage) {
      errors.push(
        `${where}[${i}] ("${step.name}"): "path" requires the stack to be loaded from an OCI image ` +
          `(submit an oci:// ref so metadata.image is set), not authored YAML`,
      );
    }
    (step.inputs ?? []).forEach((input, j) => {
      validateInputSource(input.from, `${where}[${i}].inputs[${j}] ("${input.name}")`, c, errors);
    });
  });
}

function validateInputSource(source: InputSource, where: string, c: SemanticCtx, errors: string[]): void {
  switch (source.kind) {
    case 'variable':
      if (!c.variableNames.has(source.name)) {
        errors.push(`${where}: variable "${source.name}" is not declared in spec.variables`);
      }
      break;
    case 'output':
      if (!c.roleNames.has(source.role)) {
        errors.push(`${where}: output references unknown role "${source.role}"`);
      } else if (!c.declaredOutputs.has(outputKey(source.role, source.step, source.output))) {
        errors.push(
          `${where}: output "${source.output}" is not declared on step "${source.step}" of role "${source.role}"`,
        );
      }
      break;
    case 'required':
      if (!c.requireRefs.has(source.reference)) {
        errors.push(`${where}: required reference "${source.reference}" is not declared in spec.requires`);
      }
      break;
    case 'topology':
      if (NETWORK_SCOPED_PROPERTIES.has(source.property) && !source.network) {
        errors.push(`${where}: topology property "${source.property}" is network-scoped and requires a network`);
      }
      break;
    case 'literal':
      break;
  }
}

function outputKey(role: string, step: string, output: string): string {
  return `${role}\u0000${step}\u0000${output}`;
}

function allStepsOfRole(role: Role): Step[] {
  const steps = [...role.steps, ...(role.teardown ?? [])];
  if (role.lifecycle) {
    for (const handler of Object.values(role.lifecycle)) {
      if (handler) steps.push(...handler.steps);
    }
  }
  return steps;
}
