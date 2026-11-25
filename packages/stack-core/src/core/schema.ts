// Structural zod schema for the Stack DSL (brokkr.io/v1alpha1) and its inferred types.
// Cross-field rules (XORs, acyclicity, reference resolution) live in ./validate.ts.

import { z } from 'zod';

// --- InputSource: discriminated union over every data-flow origin ------------

export const TopologyPropertySchema = z.enum([
  'name',
  'ip',
  'gpuCount',
  'gpuModel',
  'numaNodes',
  'nvlinkPeers',
  'cpuCount',
  'memoryGiB',
  'nic',
  'networkIp',
  'networkNumaNode',
  'rdma',
  'mtu',
]);

export const VariableSourceSchema = z.object({
  kind: z.literal('variable'),
  name: z.string(),
});

export const OutputSourceSchema = z.object({
  kind: z.literal('output'),
  role: z.string(),
  step: z.string(),
  output: z.string(),
});

export const RequiredSourceSchema = z.object({
  kind: z.literal('required'),
  reference: z.string(),
  path: z.string(),
});

/** A `required` source's path is `surface.<exportName>`; returns the export name. */
export function surfaceName(path: string): string {
  return path.replace(/^surface\./, '');
}

export const TopologySourceSchema = z.object({
  kind: z.literal('topology'),
  property: TopologyPropertySchema,
  network: z.string().optional(),
});

export const LiteralSourceSchema = z.object({
  kind: z.literal('literal'),
  value: z.string(),
});

export const InputSourceSchema = z.discriminatedUnion('kind', [
  VariableSourceSchema,
  OutputSourceSchema,
  RequiredSourceSchema,
  TopologySourceSchema,
  LiteralSourceSchema,
]);

// --- requires[] / capabilities[] ---------------------------------------------

export const ClaimRefSchema = z.object({ kind: z.string(), name: z.string() });

export const RequiredCapabilitySchema = z.object({
  kind: z.string(),
  reference: z.string(),
  provision: z.boolean().optional(),
  claimRef: ClaimRefSchema.optional(),
  spec: z.record(z.unknown()).optional(),
});

export const CapabilitySchema = z.object({
  kind: z.string(),
  name: z.string(),
  version: z.number(),
  variant: z.string().optional(),
  exports: z.record(InputSourceSchema),
});

// --- topologyConstraints[] ----------------------------------------------------

export const TopologyConstraintSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NVLinkDomain'), require: z.literal('same') }),
  z.object({ kind: z.literal('NUMANode'), require: z.enum(['same', 'local']) }),
  z.object({ kind: z.literal('Network'), name: z.string(), require: z.enum(['same', 'nonBlocking']) }),
  z.object({ kind: z.literal('Fabric'), require: z.enum(['same', 'nonBlocking']) }),
]);

// --- step ---------------------------------------------------------------------

export const ExecutorSchema = z.enum(['bash', 'python', 'docker', 'ansible', 'terraform']);

// Executor scope is a property of the executor kind: ansible/terraform are
// orchestrators that act on a whole role from one elected control host
// (PER_ROLE); everything else runs on each host that lists the role (PER_HOST).
// Canonical home so the reconciler, the input resolver, and the graph view all
// agree on scope (and don't each re-derive it).
export const PER_ROLE_EXECUTORS: ReadonlySet<z.infer<typeof ExecutorSchema>> = new Set([
  'ansible',
  'terraform',
] as const);

export function scopeOf(executor: z.infer<typeof ExecutorSchema>): 'PER_HOST' | 'PER_ROLE' {
  return PER_ROLE_EXECUTORS.has(executor) ? 'PER_ROLE' : 'PER_HOST';
}

export const StepInputSchema = z.object({
  name: z.string(),
  from: InputSourceSchema,
  optional: z.boolean().optional(),
});

export const StepOutputSchema = z.object({
  name: z.string(),
  path: z.string(),
  // Presentation hint: when true, the captured value is a secret and the UI masks
  // it behind a reveal toggle. Does not change how the value is resolved or wired.
  sensitive: z.boolean().optional(),
});

// Payload refs the agent's fetcher
// can materialize for the host-native executors: a local dev scheme (dir://,
// file://), an HTTP(S) tarball (optionally digest-pinned via #sha256:…), an
// explicit oci:// ref, a digest-pinned ref (…@sha256:…), or a bare registry
// path (contains a "/"). Reject anything else at submit time so a malformed
// payload ref surfaces on the server, not as a SETUP_FAILED on a remote host.
// Docker steps carry an ordinary image ref the daemon resolves, so they are exempt.
const PAYLOAD_REF_SCHEME = /^(dir|file|oci|https?):\/\//;

function isFetchablePayloadRef(ref: string): boolean {
  return PAYLOAD_REF_SCHEME.test(ref) || ref.includes('@sha256:') || ref.includes('/');
}

export const StepSchema = z
  .object({
    name: z.string(),
    idempotent: z.boolean().optional(),
    upgraded: z.boolean().optional(),
    executor: ExecutorSchema,
    // A step's payload is exactly ONE of `image`, `command`, or `path`:
    //   image:   a fetchable payload ref (dir://, oci://, http(s)://, …) the agent
    //            materializes into payload/ (or runs as a container, for docker).
    //   command: an inline script body (bash/python only) written straight to the
    //            payload entry file — no fetch.
    //   path:    a payload directory INSIDE the stack's own OCI image (self-
    //            reference); the agent pulls the stack image and runs
    //            payloads/<path>/<entry>. Only valid when the stack was loaded from
    //            an OCI image (metadata.image set). host-native executors only.
    image: z.string().min(1).optional(),
    command: z.string().min(1).optional(),
    path: z.string().min(1).optional(),
    inputs: z.array(StepInputSchema).optional(),
    outputs: z.array(StepOutputSchema).optional(),
    // docker only: grant the container host PID/network namespaces and a writable
    // /host bind. Default false → the host is bind-mounted read-only with no host
    // namespaces. Opt in only for steps that genuinely manage the host.
    privileged: z.boolean().optional(),
  })
  .superRefine((step, ctx) => {
    const hasImage = step.image !== undefined;
    const hasCommand = step.command !== undefined;
    const hasPath = step.path !== undefined;
    const sources = [hasImage, hasCommand, hasPath].filter(Boolean).length;

    // Inline command + path are host-native only (the agent materializes a payload
    // dir and runs the executor's entry file). docker runs an image directly.
    if ((hasCommand || hasPath) && step.executor === 'docker') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [hasPath ? 'path' : 'command'],
        message: `docker steps require an "image" (not ${hasPath ? '"path"' : '"command"'})`,
      });
      return;
    }
    if (hasCommand && step.executor !== 'bash' && step.executor !== 'python') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['command'],
        message: `inline "command" is only supported for the bash/python executors, not "${step.executor}"`,
      });
      return;
    }

    if (step.executor === 'docker') {
      if (!hasImage) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['image'], message: 'docker steps require an "image"' });
      }
      return;
    }

    // Host-native executors: exactly one of image / command / path.
    if (sources !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['image'],
        message: 'a step needs exactly one of "image", "command", or "path"',
      });
      return;
    }

    if (hasImage && !isFetchablePayloadRef(step.image!)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['image'],
        message:
          `unsupported payload ref "${step.image}": expected dir://, file://, oci://, http(s)://, ` +
          `a digest-pinned ref (…@sha256:…), or a registry path (…/…)`,
      });
    }
  });

// --- role ---------------------------------------------------------------------

export const LifecycleHandlerSchema = z.object({
  steps: z.array(StepSchema).min(1),
});

export const RoleLifecycleSchema = z.object({
  onEvacuate: LifecycleHandlerSchema.optional(),
  onRejoin: LifecycleHandlerSchema.optional(),
  onDegraded: LifecycleHandlerSchema.optional(),
});

// A periodic health check the agent runs PER_HOST on each host of the role once
// the role converges: `command` is an exec/bash line where exit 0 = passing
// (HTTP/TCP checks are expressible as `curl -sf …` / `nc -z …`). `readinessProbe`
// gates roles that dependOn this one until it passes; `livenessProbe` is reported
// only. intervalSeconds throttles the check (quantized to the reconcile tick).
export const ProbeSchema = z.object({
  command: z.string().min(1),
  intervalSeconds: z.number().int().positive().optional(),
  timeoutSeconds: z.number().int().positive().optional(),
});

export const RoleSchema = z.object({
  dependsOn: z.array(z.string()).optional(),
  steps: z.array(StepSchema).min(1),
  teardown: z.array(StepSchema).optional(),
  lifecycle: RoleLifecycleSchema.optional(),
  readinessProbe: ProbeSchema.optional(),
  livenessProbe: ProbeSchema.optional(),
  // Fault domain + min-healthy quorum budget — REQUIRED on every role.
  // Roles that share a `faultDomain` label pool into one domain; `minHealthy` is that
  // domain's floor (at least this many members must stay healthy, or a drain is
  // vetoed by the mesh). No opt-out, no default: admission rejects a role missing
  // either, and the node refuses a composition whose roles don't all carry them.
  faultDomain: z.string().min(1),
  minHealthy: z.number().int().nonnegative(),
});

// --- host ---------------------------------------------------------------------

export const OciLayerSchema = z.object({ name: z.string(), image: z.string() });
export const HostLayerSchema = z.union([z.string(), OciLayerSchema]);
export const OnRemoveSchema = z.enum(['drain', 'release']);

export const HostSchema = z.object({
  rentalId: z.string().optional(),
  provisionCount: z.number().int().positive().optional(),
  profile: z.string().optional(),
  topologyConstraints: z.array(TopologyConstraintSchema).optional(),
  image: z.string(),
  layers: z.array(HostLayerSchema).optional(),
  // SSH keys injected into the OS at provision time. The hub provision flow
  // requires at least one key for a provisioned host (no rentalId). Declare keys
  // either way (or both):
  //   sshKeyIds — existing hub SSH key ids (stable, but reseed-dependent).
  //   sshKeys   — raw public keys ("ssh-ed25519 AAAA… comment"). Any key not
  //               already registered is registered for the stack's tenant
  //               on first provision, so you can paste a key without pre-creating
  //               it or chasing ids across resets.
  sshKeyIds: z.array(z.string()).optional(),
  sshKeys: z.array(z.string()).optional(),
  roles: z.array(z.string()).min(1),
  onRemove: OnRemoveSchema.optional(),
});

// --- variable -----------------------------------------------------------------

export const VariableSchema = z.object({
  name: z.string(),
  value: z.string().optional(),
  from: InputSourceSchema.optional(),
});

// --- Stack (top level) --------------------------------------------------

export const StackMetadataSchema = z.object({
  name: z.string(),
  datacenter: z.string(),
  tenant: z.string(),
  labels: z.record(z.string()).optional(),
  // Server-assigned canonical identity. Authored YAML omits it; the engine
  // stamps a UUID at admission and keys everything (in-memory state, persistence,
  // the sub-CA, the bootstrap JWT) on it. `name` is a human label and may collide
  // across stacks — `uid` is the sole identifier the engine looks up by.
  uid: z.string().optional(),
  // Server-assigned upgrade nonce. Stamped at admission (1) and bumped each time
  // the unit's spec changes under the same uid (re-apply / layer = an upgrade).
  // Propagated to agents so they can cancel in-flight steps of a superseded
  // version. Authored YAML omits it; the engine owns it.
  version: z.number().int().nonnegative().optional(),
  // Engine-owned fleet allocations: provisionCount slot key (`h<hostIdx>-<member>`)
  // → the real device id allocated to it from the zone controller fleet. Stamped by the
  // allocator and persisted in the spec (the only durable record), so a slot keeps
  // its machine across reconciles and restarts. Authored YAML omits it.
  allocations: z.record(z.string()).optional(),
  // Self-reference: the stack's own OCI image ref (the one the reconciler pulled
  // this stack.yaml out of). Loader-stamped (the packaged stack.yaml omits it —
  // the digest isn't known at pack time). Enables `path:` steps, which resolve to
  // payloads/<path> inside THIS image.
  image: z.string().optional(),
  registry: z.string().optional(),
});

export const StackSpecSchema = z.object({
  capabilities: z.array(CapabilitySchema).optional(),
  requires: z.array(RequiredCapabilitySchema).optional(),
  hosts: z.array(HostSchema).min(1),
  variables: z.array(VariableSchema).optional(),
  roles: z.record(RoleSchema),
  paused: z.boolean().optional(),
  // Custom reconcile cadence (seconds): how often the engine runs a wave over
  // this stack. Omitted → the server default (30s). Lets an expensive
  // stack poll less often, or a latency-sensitive one poll faster.
  reconcileIntervalSeconds: z.number().int().positive().optional(),
});

export const StackSchema = z.object({
  apiVersion: z.literal('brokkr.io/v1alpha1'),
  kind: z.literal('Stack'),
  metadata: StackMetadataSchema,
  spec: StackSpecSchema,
});

// --- inferred types (single source of truth for the engine) ------------------

export type TopologyProperty = z.infer<typeof TopologyPropertySchema>;
export type TopologyConstraint = z.infer<typeof TopologyConstraintSchema>;
export type InputSource = z.infer<typeof InputSourceSchema>;
export type RequiredCapability = z.infer<typeof RequiredCapabilitySchema>;
export type Capability = z.infer<typeof CapabilitySchema>;
export type Executor = z.infer<typeof ExecutorSchema>;
export type StepInput = z.infer<typeof StepInputSchema>;
export type StepOutput = z.infer<typeof StepOutputSchema>;
export type Step = z.infer<typeof StepSchema>;
export type LifecycleHandler = z.infer<typeof LifecycleHandlerSchema>;
export type Probe = z.infer<typeof ProbeSchema>;
export type Role = z.infer<typeof RoleSchema>;
export type Host = z.infer<typeof HostSchema>;
export type HostLayer = z.infer<typeof HostLayerSchema>;
export type Variable = z.infer<typeof VariableSchema>;
export type StackSpec = z.infer<typeof StackSpecSchema>;
export type Stack = z.infer<typeof StackSchema>;

/** Parse + structurally validate an unknown value into a Stack. Throws ZodError on failure. */
export function parseStack(input: unknown): Stack {
  return StackSchema.parse(input);
}
