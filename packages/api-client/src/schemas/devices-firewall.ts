import { z } from 'zod';

export const FirewallFormatSchema = z
  .enum(['ufw', 'iptables'])
  .describe(
    'Command dialect to render the ruleset in. `ufw` emits native ufw commands; `iptables` emits the equivalent raw iptables/ip6tables commands, including the loopback/conntrack baseline and dual-stack coverage ufw applies implicitly.',
  );

export const DeviceFirewallRulesQuerySchema = z.object({
  format: FirewallFormatSchema.optional().default('ufw'),
});

export const FirewallCommandSchema = z
  .object({
    command: z
      .string()
      .describe(
        'The shell command(s) to run on the zone controller for this rule, e.g. "ufw allow from 10.2.0.0/16 comment \'x\'". Newline-separated when one rule needs several commands in the requested format.',
      ),
    comment: z
      .string()
      .optional()
      .describe('Operator-facing rationale for the rule. Also embedded in the command for ufw variants.'),
  })
  .describe('One firewall command, with its optional rationale.');

export const FirewallBlockSchema = z
  .object({
    id: z.string().describe('Stable block identifier, e.g. "firewall-rules", "firewall-defaults", "nat-forwarding".'),
    title: z.string().describe('Human-readable block title shown above the copyable command set.'),
    description: z.string().optional().describe('One-line explanation of what the block does.'),
    vpcOnly: z.boolean().describe('True when the block is only emitted for VPC-network zones.'),
    commands: z
      .array(FirewallCommandSchema)
      .describe('Ordered commands. Order is significant — rules are evaluated top-to-bottom.'),
  })
  .describe('A labeled, ordered set of firewall commands rendered as one copyable text block.');

export const DeviceFirewallRulesResponseSchema = z
  .object({
    deviceId: z.string().uuid().describe('UUID of the device the ruleset was rendered for.'),
    isVpc: z.boolean().describe("Whether the device's zone is a VPC network (drives the VPC-only blocks)."),
    format: FirewallFormatSchema.describe('Dialect the commands were rendered in.'),
    blocks: z
      .array(FirewallBlockSchema)
      .describe("Ordered blocks. Concatenating every block's commands in order yields the full ruleset."),
  })
  .describe('Structured firewall ruleset for a device, rendered in-process from the typed DeviceContext.');

export type FirewallFormat = z.infer<typeof FirewallFormatSchema>;
export type DeviceFirewallRulesQuery = z.infer<typeof DeviceFirewallRulesQuerySchema>;
export type FirewallCommand = z.infer<typeof FirewallCommandSchema>;
export type FirewallBlock = z.infer<typeof FirewallBlockSchema>;
export type DeviceFirewallRulesResponse = z.infer<typeof DeviceFirewallRulesResponseSchema>;
