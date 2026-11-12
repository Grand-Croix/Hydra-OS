import { z } from 'zod';

const LAYER_GROUP_SLUGS = [
  'baseOS',
  'legacy',
  'gpuDriver',
  'gpuFramework',
  'mlFramework',
  'miscSoftware',
  'tee',
  'liveOS',
] as const;
const COMPONENT_GROUP_SLUGS = ['gpuDriver', 'gpuFramework', 'mlFramework', 'miscSoftware', 'tee'] as const;
const COMPONENT_CAPABLE_GROUPS: ReadonlySet<string> = new Set([...COMPONENT_GROUP_SLUGS, 'liveOS']);

const RequiresGroupSchema = z.object({
  group: z.enum(LAYER_GROUP_SLUGS).describe('Group slug the required layers live in'),
  layers: z
    .array(z.string())
    .default([])
    .describe('Required layer names in that group; any one of them satisfies the requirement'),
});

const ManifestEntrySchema = z
  .object({
    kind: z.enum(['base', 'component', 'legacy']).describe('Layer kind'),
    name: z.string().min(1).describe('Layer slug, unique within its group'),
    version: z.string().nullable().describe('Layer version; null when the layer is unversioned'),
    filename: z.string().describe('Blob filename; its suffix sets the compression'),
    sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/i)
      .describe('sha256 of the blob bytes, which is also its content-addressed key'),
    size: z.number().int().nonnegative().describe('Blob size in bytes'),
    os_distro: z.string().describe('OS distro the layer targets'),
    os_version: z.string().describe('OS version the layer targets'),
    os_codename: z.string().describe('OS codename the layer targets'),
    arch: z.enum(['amd64', 'arm64']).describe('CPU architecture the layer targets'),
    variant: z.string().nullable().describe('Build variant; null when there is none'),
    kernel: z.string().nullable().describe('Kernel version the layer targets; null when it is kernel-independent'),
    release_version: z.string().nullable().describe('Upstream release version; null when there is none'),
    source_version: z
      .string()
      .nullish()
      .describe('Build provenance: source revision of the layer; absent or null when the pipeline withholds it'),
    built_at: z.string().datetime().describe('When the layer was built'),
    built_by_pipeline_id: z
      .number()
      .int()
      .positive()
      .nullish()
      .describe('Build provenance: pipeline that built the layer; absent or null when the pipeline withholds it'),
    url: z.string().url().describe('URL of the layer blob'),
    group: z.enum(LAYER_GROUP_SLUGS).describe('Slug of the group the layer belongs to'),
    family: z.string().optional().describe('Catalog family of the layer'),
    display_name: z.string().min(1).describe('Label the provisioning form shows'),
    requires: z.array(RequiresGroupSchema).default([]).describe('Cross-group requirements of this artifact'),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.kind === 'base' && entry.group !== 'baseOS') {
      ctx.addIssue({
        code: 'custom',
        path: ['group'],
        message: `base entries must have group='baseOS', got '${entry.group}'`,
      });
    }
    if (entry.kind === 'legacy' && entry.group !== 'legacy') {
      ctx.addIssue({
        code: 'custom',
        path: ['group'],
        message: `legacy entries must have group='legacy', got '${entry.group}'`,
      });
    }
    if (entry.kind === 'component' && !COMPONENT_CAPABLE_GROUPS.has(entry.group)) {
      ctx.addIssue({
        code: 'custom',
        path: ['group'],
        message: `component entries must use one of [${[...COMPONENT_CAPABLE_GROUPS].join(', ')}], got '${entry.group}'`,
      });
    }
  });

const ManifestGroupSchema = z
  .object({
    slug: z.string().min(1).describe('Stable group identifier'),
    name: z.string().min(1).describe('Group name the provisioning form shows'),
    selection_type: z
      .enum(['SINGLE_SELECT', 'MULTI_SELECT'])
      .describe('How many layers a user can pick from the group'),
  })
  .strict();

const MANIFEST_SCHEMA_VERSION = 7;

export const ManifestSchema = z
  .object({
    schema_version: z
      .literal(MANIFEST_SCHEMA_VERSION)
      .describe('Manifest contract version; the importer accepts only this value'),
    version: z.string().min(1).describe('Release version'),
    env: z.enum(['dev', 'stg', 'prod']).describe('Environment of the release; with version it names one build'),
    generated_at: z.string().datetime().describe('When the pipeline wrote the manifest'),
    pipeline_id: z
      .number()
      .int()
      .positive()
      .nullish()
      .describe('Build provenance: pipeline that produced the release; absent or null when the pipeline withholds it'),
    promoted_from: z
      .string()
      .nullish()
      .describe('Build provenance: release this one was promoted from; absent or null when the pipeline withholds it'),
    promoted_at: z.string().datetime().optional().describe('When the release was promoted'),
    promoted_by_pipeline_id: z
      .number()
      .int()
      .positive()
      .nullish()
      .describe('Build provenance: pipeline that promoted the release; absent or null when the pipeline withholds it'),
    groups: z.array(ManifestGroupSchema).default([]).describe('Groups of the provisioning form'),
    layers: z.array(ManifestEntrySchema).describe('One entry per layer artifact'),
  })
  .strict();

export type ManifestEntry = z.infer<typeof ManifestEntrySchema>;
