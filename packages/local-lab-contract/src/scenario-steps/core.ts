import { z } from 'zod';
import { jsonDescription, zodToJsonSchema } from 'zod-to-json-schema';

import { DurationSchema } from '../schemas/scenario';

export const CORE_STEP_IDS = [
  'provision',
  'reprovision',
  'power-cycle',
  'end-rental',
  'verify-os',
  'verify-layers',
  'verify-disk',
  'rescue-activate',
  'rescue-deactivate',
  'verify-cloud-init',
  'provision-ipxe-custom',
  'spoke-failover',
  'spoke-resume',
  'os-cycle',
  'disk-layout-cycle',
  'plan.run',
  'suite.run',
  'hub.request',
  'lab.request',
  'lab.wait-run',
  'lab.poll',
  'assert',
] as const;
export type CoreStepId = (typeof CORE_STEP_IDS)[number];

export interface StepSpecBody {
  label: string;
  withSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  requires: { device: boolean; hub: boolean; lab: boolean };
}

/** A catalog entry: `with` is the one declaration of the step input; `withSchema` is derived from it. */
export interface StepDefinition<W extends z.AnyZodObject = z.AnyZodObject> extends StepSpecBody {
  with: W;
}

function withJsonSchema(schema: z.AnyZodObject): Record<string, unknown> {
  const derived: Record<string, unknown> = {
    ...zodToJsonSchema(schema, { $refStrategy: 'none', postProcess: jsonDescription }),
  };
  // the lab compiles withSchema with a strict 2020-12 Ajv, which refuses the draft-07 $schema the converter stamps
  delete derived.$schema;
  return derived;
}

export function defineStepSpec<W extends z.AnyZodObject>(
  def: Omit<StepDefinition<W>, 'withSchema'>,
): StepDefinition<W> {
  return { ...def, withSchema: withJsonSchema(def.with) };
}

/** `jsonDescription` spreads this JSON into the derived property, so one call sets both keywords. */
export function field<T extends z.ZodTypeAny>(schema: T, title: string, description: string): T {
  return schema.describe(JSON.stringify({ title, description }));
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});
const noOutputs = obj({});

const DiskGroupSchema = z
  .object({
    group: z.string().optional().describe('Disk group name'),
    config: z.string().optional().describe('RAID or disk configuration of the group'),
    file_system: z.string().optional().describe('Filesystem the group is formatted with'),
    mountpoint: z.string().optional().describe('Where the group is mounted'),
  })
  // a disk group carries free-form extra keys the picker round-trips
  .passthrough()
  .describe('One disk group of a layout');

const DiskLayoutSchema = z
  .object({
    label: z.string().optional().describe('Layout label'),
    os: DiskGroupSchema.optional().describe('The disk group that holds the OS'),
    data: z.array(DiskGroupSchema).optional().describe('The data disk groups'),
  })
  .strict()
  .describe('A disk layout selection');

const ProvisionWithSchema = z
  .object({
    deploymentName: field(
      z.string().min(1).optional(),
      'Deployment name',
      'Name of the deployment the step creates; a fixed e2e name when unset',
    ),
    osSlug: field(z.string().optional(), 'Base OS', 'Slug of the base OS to install; the stack default when unset'),
    customizations: field(
      z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
      'Customizations',
      'OS-customization layer slugs keyed by layer group',
    ),
    cloudInit: field(
      z.union([z.string(), z.record(z.string(), z.unknown())]).optional(),
      'Cloud-init',
      'User data for the installed OS, as text or an object',
    ),
    ipxeUrl: field(z.string().optional(), 'Custom iPXE URL', 'iPXE script URL the device boots instead of the OS'),
    diskLayout: field(
      DiskLayoutSchema.optional(),
      'Disk layout',
      'The disk layout to apply; the device default when unset',
    ),
  })
  .strict();

const NoWithSchema = z.object({}).strict();

const RouteFields = {
  route: field(z.string(), 'Route', 'Contract route id the step calls'),
  params: field(
    z.record(z.union([z.string(), z.number()])).default({}),
    'Path parameters',
    'Values for the :params in the route path',
  ),
  query: field(
    z.record(z.union([z.string(), z.number(), z.boolean()])).default({}),
    'Query',
    'Query string parameters',
  ),
};

const RequestWithSchema = z
  .object({
    ...RouteFields,
    body: field(z.unknown().optional(), 'Body', 'JSON request body'),
    expectStatus: field(
      z.number().int().optional(),
      'Expected status',
      'The status the step expects; any 2xx when unset',
    ),
  })
  .strict();

const requestOutputs = obj({ status: { type: 'integer' }, body: {} });

const pollInterval = field(DurationSchema.default('5s'), 'Interval', 'Wait between two reads');

const onDevice = { device: true, hub: true, lab: false };
const onDeviceAndLab = { device: true, hub: true, lab: true };
const free = { device: false, hub: false, lab: false };

export const CORE_STEP_SPECS = {
  provision: defineStepSpec({
    label: 'Provision',
    with: ProvisionWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  reprovision: defineStepSpec({
    label: 'Reprovision',
    with: ProvisionWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'power-cycle': defineStepSpec({
    label: 'Power cycle',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'end-rental': defineStepSpec({
    label: 'End rental → INVENTORY',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'verify-os': defineStepSpec({
    label: 'Verify booted OS',
    with: z
      .object({
        osSlug: field(
          z.string().optional(),
          'Base OS',
          'Slug the booted OS must match; the provisioned one when unset',
        ),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'verify-layers': defineStepSpec({
    label: 'Verify OS-customization layers',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'verify-disk': defineStepSpec({
    label: 'Verify disk layout',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'rescue-activate': defineStepSpec({
    label: 'Activate rescue (boot live OS)',
    with: z
      .object({
        rescueOs: field(z.string().optional(), 'Rescue OS', 'Slug of the live OS to boot; the hub default when unset'),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'rescue-deactivate': defineStepSpec({
    label: 'Exit rescue (installed OS)',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'verify-cloud-init': defineStepSpec({
    label: 'Verify cloud-init sections',
    with: z
      .object({
        user: field(z.string().optional(), 'User', 'Cloud-init user to log in as; brokkre2e when unset'),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'provision-ipxe-custom': defineStepSpec({
    label: 'Provision custom iPXE (URL stored)',
    with: z
      .object({
        ipxeUrl: field(
          z.string().optional(),
          'Custom iPXE URL',
          'iPXE script URL to store; a trusted test URL when unset',
        ),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'spoke-failover': defineStepSpec({
    label: 'Spoke failover (kill working spoke)',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDeviceAndLab,
  }),
  'spoke-resume': defineStepSpec({
    label: 'Spoke restart-resume',
    with: NoWithSchema,
    outputSchema: noOutputs,
    requires: onDeviceAndLab,
  }),
  'os-cycle': defineStepSpec({
    label: 'Cycle base OSes (provision, verify, reprovision)',
    with: z
      .object({
        osSlugs: field(z.array(z.string().min(1)).min(1), 'Base OSes', 'Slugs to provision and verify, in order'),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'disk-layout-cycle': defineStepSpec({
    label: 'Cycle disk layouts (provision, verify, reprovision)',
    with: z
      .object({
        layouts: field(z.array(DiskLayoutSchema).min(1), 'Disk layouts', 'Layouts to provision and verify, in order'),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'plan.run': defineStepSpec({
    label: 'Run an assembled plan',
    with: z
      .object({
        plan: field(z.record(z.unknown()), 'Plan', 'The plan to run on the scenario device'),
      })
      .strict(),
    outputSchema: noOutputs,
    requires: onDevice,
  }),
  'suite.run': defineStepSpec({
    label: 'Run a ts-e2e suite file',
    with: z
      .object({
        file: field(
          z.string().regex(/^[a-z0-9-]+\.test\.ts$/),
          'Suite file',
          'A ts-e2e suite file name, such as test-smoke.test.ts',
        ),
      })
      .strict(),
    outputSchema: obj({ passed: { type: 'integer' }, failed: { type: 'integer' }, cases: { type: 'array' } }),
    requires: free,
  }),
  'hub.request': defineStepSpec({
    label: 'Call a hub route',
    with: RequestWithSchema,
    outputSchema: requestOutputs,
    requires: { device: false, hub: true, lab: false },
  }),
  'lab.request': defineStepSpec({
    label: 'Call a lab route',
    with: RequestWithSchema,
    outputSchema: requestOutputs,
    requires: { device: false, hub: false, lab: true },
  }),
  'lab.wait-run': defineStepSpec({
    label: 'Wait for a lab run',
    with: z
      .object({
        runId: field(z.string().min(1), 'Run', 'Id of the lab run to wait for'),
        within: field(DurationSchema.default('30m'), 'Deadline', 'How long the run may take to finish'),
        interval: pollInterval,
      })
      .strict(),
    outputSchema: obj({
      runId: { type: 'string' },
      status: { type: 'string' },
      exitCode: { type: ['integer', 'null'] },
    }),
    requires: { device: false, hub: false, lab: true },
  }),
  'lab.poll': defineStepSpec({
    label: 'Poll a lab route',
    with: z
      .object({
        ...RouteFields,
        until: field(
          z.string().min(1),
          'Until',
          'Bare CEL condition over body, now (epoch ms), params, steps, baseline and env; the step passes once it holds',
        ),
        within: field(DurationSchema.default('10m'), 'Deadline', 'How long the condition may take to hold'),
        interval: pollInterval,
      })
      .strict(),
    outputSchema: obj({ status: { type: 'integer' }, body: {}, attempts: { type: 'integer' } }),
    requires: { device: false, hub: false, lab: true },
  }),
  assert: defineStepSpec({ label: 'Assert a condition', with: NoWithSchema, outputSchema: noOutputs, requires: free }),
} satisfies Record<CoreStepId, StepDefinition>;
