import { z } from 'zod';

export const PluginStatusReasonSchema = z
  .enum([
    'default-on',
    'configured',
    'layer-on',
    'default-off',
    'not-configured',
    'layer-off',
    'load-failed',
    'no-hub-backend',
  ])
  .describe('Why the plugin has its enabled state. A client prints a code that it does not know as it is.');

export const PluginStatusRowSchema = z.object({
  id: z.string().describe('Plugin id from the hydraos key of the package.'),
  package: z.string().describe('Package name.'),
  version: z.string().describe('Version from the package.json of the package.'),
  installedIn: z
    .enum(['hub', 'operator-root'])
    .describe('Where the hub found the package: its own dependencies or the operator root.'),
  enabled: z.boolean().describe('Whether the hub runs the plugin.'),
  reason: PluginStatusReasonSchema,
  layer: z
    .string()
    .optional()
    .describe(
      'Label of the layer that set enabled: a preset spec, the operator file path or an environment variable name. Present for layer-on and layer-off.',
    ),
  missingSettings: z
    .array(z.string())
    .optional()
    .describe('Top-level setting keys that failed validation. Present for not-configured only. Never a value.'),
  settingSources: z
    .record(z.string())
    .describe(
      'Source of each top-level setting key: a preset spec, the operator file path, an overlay variable name, or env:<NAME>. Never a value.',
    ),
  ignoredSettings: z
    .array(z.string())
    .describe('Top-level setting keys that the plugin settings schema does not read. Never a value.'),
});

export const PluginConfigLayerSchema = z.object({
  kind: z.enum(['base-preset', 'preset', 'operator-file', 'overlay']).describe('Kind of config layer.'),
  spec: z.string().describe('Preset spec, operator file path, or overlay variable name. Never a value.'),
  version: z.string().optional().describe('Version of a package preset.'),
});

export const PluginContractBindingSchema = z.object({
  contract: z.string().describe('Contract id, such as hydraos/geocoder/v1.'),
  cardinality: z.enum(['one', 'one-per-key', 'many']).describe('How many providers the contract binds.'),
  runsOn: z.enum(['hub', 'web']).describe('Where the providers of the contract run.'),
  key: z.string().optional().describe('Key of a one-per-key contract.'),
  provider: z.string().nullable().describe('Plugin id that holds the binding, or null when no plugin holds it.'),
  candidates: z.array(z.string()).describe('Enabled plugin ids that provide the contract, in plugin-id order.'),
  reason: z
    .string()
    .describe(
      'Binding reason: bind, prefer, only-candidate, owner-fallback, no-candidate, every-candidate or contest.',
    ),
  layer: z.string().optional().describe('Layer label of the bind or prefer entry that picked the provider.'),
  fallback: z.string().optional().describe('Owner fallback label, such as core-smtp.'),
  definedBy: z.string().describe('hydraos for a core contract, or the owner plugin id.'),
  slots: z.array(z.string()).describe('Slots that the contract groups.'),
});

export const PluginNoticeSchema = z.object({
  level: z.enum(['warn', 'info']).describe('Notice level.'),
  code: z.string().describe('Notice code, such as W1 or I4.'),
  message: z.string().describe('The boot log text of the notice. It holds no setting value.'),
});

export const PluginGrantRowSchema = z.object({
  pluginId: z.string().describe('Id of an enabled plugin.'),
  declared: z
    .array(z.string())
    .describe('Capability items the plugin manifest declares, as <kind>:<value>: gates, CSP sources and db:full.'),
  granted: z.array(z.string()).describe('Capability items the config layers grant to the plugin, as <kind>:<value>.'),
  missing: z
    .array(z.string())
    .describe('Declared items that no layer grants. A running hub has none, since one stops the boot.'),
  sources: z
    .record(z.string())
    .describe(
      'Layer label of each granted item: a preset spec, the operator file path or the GRANTS variable name. Never a value.',
    ),
});

export const PluginStatusSchema = z.object({
  sdkVersion: z.string().describe('Version of @hydrahost/plugin-sdk that the hub runs.'),
  configLayers: z.array(PluginConfigLayerSchema).describe('Config layers in merge order, lowest first.'),
  plugins: z.array(PluginStatusRowSchema).describe('One row per discovered plugin package, in plugin-id order.'),
  grants: z.array(PluginGrantRowSchema).describe('One capability grant row per enabled plugin, in package order.'),
  bindings: z.array(PluginContractBindingSchema).describe('Every contract binding row that the hub resolved at boot.'),
  notices: z.array(PluginNoticeSchema).describe('Binding warnings and notes from boot (codes I2 to I5 and W1).'),
});

export type PluginStatusReason = z.infer<typeof PluginStatusReasonSchema>;
export type PluginStatusRow = z.infer<typeof PluginStatusRowSchema>;
export type PluginConfigLayer = z.infer<typeof PluginConfigLayerSchema>;
export type PluginContractBinding = z.infer<typeof PluginContractBindingSchema>;
export type PluginGrantRow = z.infer<typeof PluginGrantRowSchema>;
export type PluginNotice = z.infer<typeof PluginNoticeSchema>;
export type PluginStatus = z.infer<typeof PluginStatusSchema>;
