import { z } from 'zod';

// api-client ships in the web bundle, so it must not import @repo/stack-core; apps/api validates the spec.

export const StackPhaseSchema = z
  .enum(['Pending', 'Reconciling', 'Fulfilled', 'Degraded', 'Paused', 'Terminating'])
  .describe(
    'Reconcile phase: Pending (admitted), Reconciling (wave in progress), Fulfilled (converged), Degraded (a step failed), Paused, or Terminating.',
  );

export const StackSummarySchema = z
  .object({
    id: z.string().describe('Server-assigned canonical stack uid (UUID).'),
    name: z.string().describe('Human label for the stack; may collide within the org.'),
    phase: StackPhaseSchema,
    paused: z.boolean().describe('Whether reconciliation is currently suspended.'),
    zoneId: z.string().nullable().describe('Target zone id, or null until placement resolves.'),
    image: z.string().nullable().describe('OCI self-reference for a packaged stack, or null.'),
    reconcileIntervalSeconds: z
      .number()
      .nullable()
      .describe('Per-stack reconcile cadence override in seconds; null means the 30s default.'),
    hostCount: z.number().describe('Number of hosts declared in the stack spec.'),
    roleCount: z.number().describe('Number of roles declared in the stack spec.'),
    createdAt: z.string().describe('ISO-8601 admission timestamp.'),
    updatedAt: z.string().nullable().describe('ISO-8601 last-update timestamp, or null.'),
  })
  .describe('One admitted Stack, summarized for list views.');

export const StackSubmitSchema = z
  .object({
    yaml: z.string().optional().describe('The Stack spec as raw YAML text (from the editor).'),
    image: z
      .string()
      .optional()
      .describe('An OCI image ref (oci://… or a registry path) to pull the packaged stack.yaml from.'),
    spec: z.record(z.unknown()).optional().describe('The Stack spec as an already-parsed JSON object.'),
    zoneId: z
      .string()
      .optional()
      .describe(
        'Zone id to place the Stack in. Overrides metadata.datacenter from the spec/image — primarily used to pick a zone when submitting an OCI image whose stack.yaml has a baked or absent datacenter.',
      ),
  })
  .refine((body) => [body.yaml, body.image, body.spec].filter((v) => v !== undefined).length === 1, {
    message: 'supply exactly one of yaml, image, or spec',
  })
  .describe('Stack submission body — supply exactly one of yaml, image, or spec.');

export const ValidationResultSchema = z
  .object({
    ok: z.boolean().describe('True when both structural and semantic validation passed.'),
    errors: z.array(z.string()).describe('Blocking validation errors; admission is refused when non-empty.'),
    warnings: z.array(z.string()).describe('Non-blocking config smells surfaced to the author.'),
  })
  .describe('Result of validating a Stack spec without admitting it.');

// Passthrough so the engine can add graph fields without breaking the contract.
const StackStepTargetSchema = z
  .object({
    target: z.string().describe('The host/role instance this step ran on.'),
    status: z.string().describe('Per-target step status (e.g. EXITED, RUNNING, BLOCKED).'),
    exitCode: z.number().optional().describe('Last exit code (0 converged · 75 in progress · 255 degraded).'),
    completedOnce: z.boolean().describe('Whether the step has completed at least once.'),
    blockedReason: z.string().optional().describe('Why the target is blocked, if it is.'),
    retries: z.number().describe('Retry count for this target.'),
  })
  .passthrough();

const StackStepSchema = z
  .object({
    name: z.string().describe('Step name.'),
    executor: z.string().describe('Executor: bash | python | docker | ansible | terraform.'),
    scope: z.enum(['PER_HOST', 'PER_ROLE']).describe('Whether the step runs per host or once per role (control host).'),
    targets: z.array(StackStepTargetSchema).describe('Per-target execution status.'),
  })
  .passthrough();

const StackRoleSchema = z
  .object({
    name: z.string().describe('Role name.'),
    phase: z.string().describe('Role phase: Pending | Reconciling | Fulfilled | Degraded.'),
    dependsOn: z.array(z.string()).describe('Roles this role depends on (topological edges).'),
    controlHostId: z.string().optional().describe('The elected sticky control host for PER_ROLE steps.'),
    steps: z.array(StackStepSchema).describe('Steps in this role, in order.'),
  })
  .passthrough();

const StackHostSchema = z
  .object({
    id: z.string().describe('Host id (rentalId or allocated server id).'),
    name: z.string().describe('Host display name.'),
    roles: z.array(z.string()).describe('Roles placed on this host.'),
    provisioned: z.boolean().describe('Whether the host is provisioned.'),
    unallocated: z.boolean().describe('A provisionCount slot still awaiting a machine.'),
    allocated: z.boolean().describe('A provisionCount slot bound to a real machine.'),
  })
  .passthrough();

const StackClaimSchema = z
  .object({
    reference: z.string().describe('Claim reference.'),
    kind: z.string().describe('Capability kind claimed.'),
    provision: z.boolean().describe('Whether this is a zone-provisioned claim.'),
    active: z.boolean().describe('Whether the claim is satisfied.'),
  })
  .passthrough();

export const StackGraphSchema = z
  .object({
    id: z.string().describe('Stack uid.'),
    name: z.string().describe('Stack name.'),
    image: z.string().optional().describe('OCI ref this unit was admitted from, if any.'),
    phase: StackPhaseSchema,
    converged: z.boolean().describe('True when every role/step has reached its terminal converged state.'),
    roleOrder: z.array(z.string()).optional().describe('Topologically ordered role names.'),
    roles: z.array(StackRoleSchema).optional().describe('Per-role execution state + steps.'),
    hosts: z.array(StackHostSchema).optional().describe('Hosts in the stack + allocation state.'),
    claims: z.array(StackClaimSchema).optional().describe('Cross-stack capability claims and their status.'),
  })
  .passthrough()
  .describe('Live execution graph + per-target status for a Stack (roles, steps, wiring, exports).');

export const StackProvisioningEntrySchema = z
  .object({
    hostId: z.string().describe('The stack spec host key.'),
    serverId: z.string().nullable().describe('The provisioned Server id, once known.'),
    status: z.enum(['requested', 'ok', 'failed']).describe('Provisioning outcome for this host slot.'),
    error: z.string().nullable().describe('Failure reason when status is failed.'),
    requestedAt: z.string().describe('ISO-8601 time the provision request was issued.'),
    updatedAt: z.string().nullable().describe('ISO-8601 time the outcome was last updated.'),
  })
  .describe('Per-host provisioning state for a Stack.');

export const StackProvisioningResponseSchema = z
  .object({ entries: z.array(StackProvisioningEntrySchema).describe('One entry per requested host slot.') })
  .describe('Provisioning state across all of a Stack’s hosts.');

export const StackMutationResponseSchema = z
  .object({
    id: z.string().describe('The affected stack uid.'),
    phase: StackPhaseSchema,
    paused: z.boolean().describe('Current paused state after the mutation.'),
  })
  .describe('Result of a lifecycle mutation (pause/resume/update).');

export const StackRemoveResponseSchema = z
  .object({
    id: z.string().describe('The removed stack uid.'),
    removed: z.boolean().describe('True when teardown completed and the stack was dropped.'),
    degradedOnRemoval: z
      .boolean()
      .describe('True when a teardown step reported DegradedOnRemoval and halted disposition.'),
  })
  .describe('Result of tearing down and removing a Stack.');

export type StackSummary = z.infer<typeof StackSummarySchema>;
export type StackGraph = z.infer<typeof StackGraphSchema>;
export type StackProvisioningEntry = z.infer<typeof StackProvisioningEntrySchema>;
export type StackProvisioningResponse = z.infer<typeof StackProvisioningResponseSchema>;
export type StackSubmit = z.infer<typeof StackSubmitSchema>;
export type StackValidationResult = z.infer<typeof ValidationResultSchema>;
