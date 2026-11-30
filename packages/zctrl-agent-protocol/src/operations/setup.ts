import { z } from 'zod';
import { ZCTRL_HOSTNAME_PATTERN } from '../hostname.js';

export { ZCTRL_HOSTNAME_PATTERN };

import { Sha256Hex } from './agent.js';

import { FailureDetailLevel } from '../failure-detail.js';

// setup.* — zone controller bootstrap setup jobs (the DEB replacement); payloads carry secrets
// and ride
// ONLY on the agent channel (never Nomad payloads or logs). Handlers are idempotent; see setup.proto.

// Every setup input carries it: the hub chooses how much host text a failure may return, and an
// agent that predates the field simply strips it. Absent = DEFAULT_FAILURE_DETAIL_LEVEL.
const failure_detail_level = FailureDetailLevel.optional().describe(
  'How much host text a failure of this job returns (summary | stderr | journal); absent means stderr.',
);

export const NON_KEYPAIR_SECRET_KINDS = ['user_password', 'ipmi_password'] as const;

export const SetupSecretKind = z
  .enum(['ssh_keypair', ...NON_KEYPAIR_SECRET_KINDS])
  .describe('Which static secret a setup.rotateSecret job replaces.');
export type SetupSecretKind = z.infer<typeof SetupSecretKind>;

export const deliverZoneFacts = {
  input: z.object({
    zone_uuid: z
      .string()
      .uuid()
      .describe('The zone identity. The zone UUID is the identity in all new interfaces; never a hostname.'),
    nomad_node_pool: z.string().min(1).describe("Nomad node pool the zone controller's Nomad client joins."),
    nomad_datacenter: z.string().min(1).describe("Nomad datacenter for the zone controller's Nomad client."),
    nomad_create_from_role: z
      .string()
      .min(1)
      .describe(
        'Name of the per-zone JWT role used for workload identity; equals the AppRole role_id. ' +
          'Feeds create_from_role in the Nomad vault {} stanza.',
      ),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when the facts were persisted on the host.'),
  }),
} as const;

export const deliverStaticSecrets = {
  input: z.object({
    user_password: z.string().min(1).describe('Zone controller user password (USER_PASSWORD in the DEB era).'),
    ipmi_password: z.string().min(1).describe('IPMI/BMC password (IPMI_PASSWORD in the DEB era).'),
    ssh_private_key: z.string().min(1).describe('Root SSH private key, PEM-encoded.'),
    ssh_public_key: z.string().min(1).describe('Root SSH public key (authorized_keys line format).'),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when the secrets were persisted on the host.'),
  }),
} as const;

export const deliverNetbirdSetupKey = {
  input: z.object({
    setup_key: z.string().min(1).describe('NetBird setup key the zone controller enrolls with.'),
    management_url: z.string().url().describe('NetBird management URL (NB_MANAGEMENT_URL in the DEB era).'),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when the key was persisted on the host.'),
  }),
} as const;

const PEM_CERTIFICATE_PATTERN = /^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/;

export const deliverNomadCerts = {
  input: z.object({
    certificate: z.string().regex(PEM_CERTIFICATE_PATTERN).describe('Leaf certificate, PEM-encoded.'),
    private_key: z
      .string()
      .min(1)
      .describe('Private key for the leaf certificate, PEM-encoded. SECRET — never logged or echoed.'),
    ca_chain: z
      .array(z.string().regex(PEM_CERTIFICATE_PATTERN))
      .min(1)
      .describe('Issuing CA chain, one PEM certificate per entry, leaf-issuer first.'),
    expires_at: z
      .string()
      .datetime()
      .describe(
        'Expiry of the leaf certificate (ISO 8601). Re-delivered on the next reconnect once past half its lifetime, or via an explicit rotation dispatch.',
      ),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when the material was installed on the host.'),
  }),
} as const;

// One rendered hosts line: an IPv4/IPv6 address, then hostname tokens. Anchors + char
// classes keep comments, markers, and control bytes out of the managed /etc/hosts block.
export const HOSTS_ENTRY_PATTERN = /^[0-9A-Fa-f:.]+( [A-Za-z0-9._-]+)+$/;

// Linux interface names: 1–15 bytes, no slash, whitespace, or colon (alias syntax).
export const INTERFACE_NAME_PATTERN = /^[A-Za-z0-9_.-]{1,15}$/;

export const collectNetworkPath = {
  input: z.object({
    hub_address: z
      .string()
      .min(1)
      .describe('Hub address to route-lookup: an IP literal or a hostname the agent resolves first.'),
    failure_detail_level,
  }),
  output: z.object({
    interface: z
      .string()
      .regex(INTERFACE_NAME_PATTERN)
      .describe('Egress interface name for the hub path (the `dev` of `ip route get`).'),
    via: z.string().describe('Next-hop gateway address; empty when the hub is on-link.'),
    source_address: z.string().describe('Preferred source address for the hub path; empty when none was reported.'),
  }),
} as const;

export const NETWORK_CONFIG_TRIAL_TIMEOUT_DEFAULT_S = 120;

// Step names: the single-file apply reports install_netplan; the two-stage apply reports
// stage_a (plain apply of file A) then stage_b (file B under the confirm-or-revert trial).
export const NETWORK_CONFIG_STEP_NAMES = [
  'stage_netplan',
  'hosts_block',
  'install_netplan',
  'stage_a',
  'stage_b',
] as const;
export type NetworkConfigStepName = (typeof NETWORK_CONFIG_STEP_NAMES)[number];

export const NetworkConfigStepStatus = z
  .enum(['changed', 'unchanged', 'pending', 'confirmed', 'reverted', 'unknown'])
  .describe(
    'changed/unchanged = plain step outcome; pending/confirmed/reverted = trial lifecycle of stage_b; ' +
      'unknown = set by the hub watchdog when the agent never reported a terminal state.',
  );
export type NetworkConfigStepStatus = z.infer<typeof NetworkConfigStepStatus>;

export const deliverNetworkConfig = {
  input: z.object({
    netplan_yaml: z
      .string()
      .min(1)
      .describe(
        'Hub-rendered netplan YAML (file A when protected_netplan_yaml is non-empty). ' +
          'The agent stages it verbatim and refuses empty or degenerate renders.',
      ),
    hosts_entries: z
      .array(z.string().regex(HOSTS_ENTRY_PATTERN))
      .describe('Rendered hosts lines ("10.0.0.5 peer-name") for the managed /etc/hosts block; may be empty.'),
    apply: z
      .boolean()
      .default(false)
      .describe('false = stage for the host-manager flip only; true also installs to /etc/netplan and applies.'),
    protected_netplan_yaml: z
      .string()
      .default('')
      .describe(
        'File B: netplan YAML for the protected interface and its dependents, applied under the ' +
          'confirm-or-revert trial. Empty = no protected interface; single-file semantics.',
      ),
    trial_timeout_s: z
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(NETWORK_CONFIG_TRIAL_TIMEOUT_DEFAULT_S)
      .describe('Seconds the agent waits for a fresh hub connection over the default route before reverting file B.'),
    protected_interface: z
      .string()
      .regex(/^([A-Za-z0-9_.-]{1,15})?$/)
      .default('')
      .describe(
        'Name of the protected (hub-path) interface for the reachability probe and bond detection; may be empty.',
      ),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when the delivered config converged on the host.'),
    steps: z
      .array(
        z.object({
          step: z
            .string()
            .min(1)
            .describe('Stable step name: "stage_netplan", "hosts_block", "install_netplan", "stage_a", "stage_b".'),
          status: NetworkConfigStepStatus,
          detail: z
            .string()
            .optional()
            .describe(
              'Optional human-readable note; never payload content. reverted = reason + staged-file path; ' +
                'pending = "pending confirmation until <ISO timestamp>"; confirmed = elapsed time.',
            ),
        }),
      )
      .describe('Ordered per-step report for operator visibility and no-op auditing.'),
  }),
} as const;

// Content-free fingerprint of one netplan file: the hub must compare bytes without receiving
// them, so identity is sha256 plus length and nothing else.
export const NetplanFileDigest = z.object({
  name: z.string().min(1).describe('Basename of the file, e.g. "00-hydra.yaml"; never a directory.'),
  present: z
    .boolean()
    .describe(
      'True exactly when the file exists on the host; a zone controller that never had a config installed is normal.',
    ),
  sha256: z
    .union([Sha256Hex, z.literal('')])
    .describe('Lowercase hex sha256 of the file bytes; empty when the file is absent.'),
  size_bytes: z.number().int().nonnegative().describe('Size of the file in bytes; 0 when the file is absent.'),
});
export type NetplanFileDigest = z.infer<typeof NetplanFileDigest>;

// One netplan file on both sides of a delivery: what the hub staged and what netplan reads.
export const NetplanFilePair = z.object({
  staged: NetplanFileDigest.describe('The hub-staged render under the agent state dir.'),
  installed: NetplanFileDigest.describe('The copy netplan reads from /etc/netplan.'),
  matches: z
    .boolean()
    .describe(
      'True exactly when both files are present and byte-identical; false when either is absent. ' +
        'The per-file `present` flags separate "nothing installed" from "installed bytes differ".',
    ),
});

// Trial state from the persisted marker: its presence means a confirm-or-revert trial may still
// revert this host, so no apply or fan-out may start underneath it.
export const NETPLAN_TRIAL_KINDS = ['netplan-try', 'timer'] as const;
export type NetplanTrialKind = (typeof NETPLAN_TRIAL_KINDS)[number];

export const NetplanTrialState = z.object({
  open: z
    .boolean()
    .describe('True when the pending-trial marker exists, i.e. the last apply never reached a terminal outcome.'),
  kind: z
    .enum([...NETPLAN_TRIAL_KINDS, ''])
    .describe('Marker mechanism: "netplan-try" or "timer"; empty when no marker, or when the marker is unreadable.'),
  deadline: z
    .union([z.string().datetime(), z.literal('')])
    .describe('ISO 8601 instant after which the trial reverts; empty when no marker, or the marker carries none.'),
  target_path: z
    .string()
    .describe('The file the trial keeps or restores; empty when no marker, or the marker is unreadable.'),
});

export const inspectNetworkConfig = {
  input: z
    .object({ failure_detail_level })
    .describe('The agent reports the netplan state it already holds; the only field is the failure detail level.'),
  output: z.object({
    netplan: NetplanFilePair.describe('File A: hub-staged render vs the installed 00-hydra.yaml.'),
    protected_netplan: NetplanFilePair.describe(
      'File B: hub-staged protected render vs the installed 01-hydra-protected.yaml.',
    ),
    pending_trial: NetplanTrialState.describe('The confirm-or-revert marker, so the hub can say "a trial is open".'),
    unmanaged_netplan_files: z
      .array(z.string().min(1))
      .describe(
        'Basenames of other *.yaml files in /etc/netplan that the agent does not manage, sorted ascending; ' +
          'a stale legacy file is visible here before an apply.',
      ),
  }),
} as const;

export const rotateSecret = {
  // Discriminated on `secret`: ssh_keypair MUST carry both halves; every other kind MUST NOT
  // carry a public half (proto: "Empty/absent for all other kinds").
  input: z.discriminatedUnion('secret', [
    z.object({
      secret: z.literal('ssh_keypair').describe('Which static secret a setup.rotateSecret job replaces.'),
      new_value: z.string().min(1).describe('The new secret value: the private key (PEM).'),
      new_public_value: z
        .string()
        .min(1)
        .describe('Public half of the keypair rotation (authorized_keys line format).'),
      failure_detail_level,
    }),
    z.object({
      secret: z.enum(NON_KEYPAIR_SECRET_KINDS).describe('Which static secret a setup.rotateSecret job replaces.'),
      new_value: z.string().min(1).describe('The new secret value.'),
      new_public_value: z.undefined().describe('Forbidden for non-keypair kinds.'),
      failure_detail_level,
    }),
  ]),
  output: z.object({
    rotated: z
      .literal(true)
      .describe('Present and true exactly when the secret was replaced and dependent services were reloaded.'),
  }),
} as const;

export const BootstrapHostVolume = z.object({
  vol_name: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
    .describe('host_volume block name, e.g. "shared".'),
  path: z
    .string()
    .regex(/^\/\S+$/)
    .describe('Absolute directory path backing the volume.'),
  read_only: z.boolean().describe('Whether Nomad mounts the volume read-only.'),
});
export type BootstrapHostVolume = z.infer<typeof BootstrapHostVolume>;

export const BootstrapCaCertificate = z.object({
  name: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
    .describe('Basename for /usr/local/share/ca-certificates/<name>.crt.'),
  pem: z
    .string()
    .regex(/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----\s*$/)
    .describe('PEM-encoded certificate. Public material — not a secret.'),
});
export type BootstrapCaCertificate = z.infer<typeof BootstrapCaCertificate>;

export const bootstrapHost = {
  input: z.object({
    zone_uuid: z.string().uuid().describe('The zone identity. The zone UUID is the identity in all new interfaces.'),
    nomad_node_pool: z.string().min(1).describe("Nomad node pool the zone controller's Nomad client joins."),
    nomad_datacenter: z.string().min(1).describe("Nomad datacenter for the zone controller's Nomad client."),
    nomad_create_from_role: z
      .string()
      .min(1)
      .describe(
        'Per-zone JWT role name; equals the AppRole role_id (immutable). ' +
          'Feeds create_from_role in the rendered vault {} stanza.',
      ),
    hostname: z
      .string()
      .regex(ZCTRL_HOSTNAME_PATTERN)
      .describe('Canonical bare bridge hostname; must pass the strict bridge-{zone5}-{device5} gate.'),
    vault_address: z.string().url().describe('Vault address for the rendered vault {} stanza.'),
    nomad_hosts: z.array(z.string().min(1)).min(1).describe('Nomad servers for client server_join retry_join.'),
    shared_volumes: z
      .array(BootstrapHostVolume)
      .describe('host_volume declarations to render and back with directories.'),
    ca_certificates: z
      .array(BootstrapCaCertificate)
      .describe('Root CAs to install under /usr/local/share/ca-certificates.'),
    client_meta: z
      .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string())
      .describe('Extra client meta entries rendered into the nomad.hcl meta {} block.'),
    failure_detail_level,
  }),
  output: z.object({
    applied: z.literal(true).describe('Present and true exactly when every non-deferred step converged.'),
    steps: z
      .array(
        z.object({
          step: z.string().min(1).describe('Stable step name, e.g. "packages", "hostname", "nomad-service".'),
          status: z
            .enum(['changed', 'unchanged', 'deferred', 'skipped'])
            .describe(
              'deferred = the step cannot complete yet; a later re-dispatch converges it. ' +
                'skipped = the step does not apply to this host (e.g. no BMC); detail names why.',
            ),
          detail: z.string().optional().describe('Optional human-readable note. Never carries secret values.'),
        }),
      )
      .describe('Ordered per-step report for operator visibility and no-op auditing.'),
  }),
} as const;

export const operations = {
  bootstrapHost,
  collectNetworkPath,
  deliverZoneFacts,
  deliverStaticSecrets,
  deliverNetbirdSetupKey,
  deliverNomadCerts,
  deliverNetworkConfig,
  inspectNetworkConfig,
  rotateSecret,
} as const;
