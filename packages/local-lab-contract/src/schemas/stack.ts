import { z } from 'zod';
import { isIpv4 } from '../ipv4';
import { ProcHealthSchema, StackSlotSchema } from './common';
import { FleetPendingSchema } from './fleet';
import { ZoneStepSchema } from './zones';

export { StackSlotSchema } from './common';

export const StackOpSectionSchema = z.enum(['stack', 'fleet']);

export const StackOpSchema = z.object({
  id: z.string().describe('Stable op id'),
  label: z.string().describe('Human label'),
  task: z.string().describe('Short prose summary of the underlying command sequence'),
  description: z.string().describe('What the op does, shown in the info popover'),
  section: StackOpSectionSchema.describe('Which control-center section owns the op'),
  group: z.enum(['status', 'bringup', 'destructive']).describe('Category the op is shown under'),
  destructive: z.boolean().describe('Whether the op tears down / wipes state'),
  needsSudo: z.boolean().describe('Whether the op requires root (e.g. vbmcd on :623)'),
  lanes: z
    .array(StackOpSectionSchema)
    .describe('Run lanes the op occupies; a running op blocks any other non-status op that shares a lane'),
});
export type StackOp = z.infer<typeof StackOpSchema>;

/** The single-flight rule the server answers 409 for: two non-status ops conflict when they share a run lane. */
export const opsShareLane = (a: Pick<StackOp, 'group' | 'lanes'>, b: Pick<StackOp, 'group' | 'lanes'>): boolean =>
  a.group !== 'status' && b.group !== 'status' && a.lanes.some((lane) => b.lanes.includes(lane));

/** Cross-process invariant: the lab reports `stale` while it is alive, but the case that matters is a
 *  recreation that never restores the API, so the client must apply the same bound during the outage. */
export const RESTART_STALE_AFTER_MS = 30 * 60 * 1000;

export const RESTART_STALE_AFTER_LABEL = `${RESTART_STALE_AFTER_MS / 60_000} minutes`;

export const RestartStatusSchema = z
  .enum(['idle', 'pending', 'stale', 'failed'])
  .describe(
    `Single discriminant for the detached stack recreation. idle = nothing in flight (render nothing); pending = the API may drop and come back under it; stale = still pending past ${RESTART_STALE_AFTER_LABEL}, read the log instead of waiting; failed = the child recorded a non-zero wipe or bring-up, see logPath. Branch on this — there is deliberately no separate pending/failed boolean to get the precedence wrong.`,
  );
export type RestartStatus = z.infer<typeof RestartStatusSchema>;

export const RestartStateSchema = z.object({
  status: RestartStatusSchema,
  reason: z.string().optional().describe('Why the restart was started, e.g. "reinit (nuke + rebuild)"'),
  opId: z.string().optional().describe('Stack op that launched the restart'),
  runId: z.string().optional().describe('Run the restart was launched from; its log holds the pre-detach output'),
  startedAt: z.number().optional().describe('Epoch ms the restart child was spawned'),
  logPath: z
    .string()
    .optional()
    .describe('Host path the detached child appends its own output to, including a refused wipe’s reason'),
});
export type RestartState = z.infer<typeof RestartStateSchema>;

export const InitTaskSchema = z.object({
  name: z.string().describe('devenv task name, colons included (e.g. "hub:init")'),
  label: z.string().describe('Display name; falls back to the raw task name for an unmapped task'),
  state: z
    .enum(['pending', 'cached', 'running', 'completed', 'failed'])
    .describe(
      'pending = did not run this bring-up and left no exit-0 sidecar behind; cached = its status predicate skipped it this bring-up and its last sidecar exited 0; running = the log is fresh with no result yet; completed/failed = this bring-up’s exit-status sidecar',
    ),
  exitCode: z.number().nullable().describe('Exit code from the status sidecar; null unless the task finished'),
  detail: z.string().nullable().describe('One-line human status — the log tail on a failure, else null'),
  updatedAt: z.number().nullable().describe('Epoch ms of the newest artifact (log or status) for this task'),
});
export type InitTask = z.infer<typeof InitTaskSchema>;

/** What the collapsed strip reports and what its log button opens: a failure outranks a task still
 *  running, being the one an operator has to act on. */
export const initFocusTask = (tasks: InitTask[]): InitTask | undefined =>
  tasks.find((t) => t.state === 'failed') ?? tasks.find((t) => t.state === 'running');

/** Satisfied this bring-up: exited 0 now, or skipped by its predicate on the strength of an earlier exit 0. */
export const initTaskDone = (t: InitTask): boolean => t.state === 'completed' || t.state === 'cached';

export const initAggregateState = (tasks: InitTask[]): Exclude<InitTask['state'], 'cached'> => {
  const focus = initFocusTask(tasks)?.state;
  if (focus === 'failed' || focus === 'running') return focus;
  return tasks.length > 0 && tasks.every(initTaskDone) ? 'completed' : 'pending';
};

export const DatastoreStatusSchema = z.object({
  id: z.string().describe('postgres | redis | nginx | thanos'),
  label: z.string(),
  status: ProcHealthSchema,
  restarts: z.number().optional().describe('process-compose restart count (climbing ⇒ crash-looping)'),
  exitCode: z.number().optional().describe('last exit code when stopped/failed'),
  detail: z.string().optional().describe('human one-liner: blocked-on reason, or the last error line from the log'),
});
// MUST stay identical to apps/local-sim/scripts/local/progress.py (Phase/Step) — parity test enforces it.
export const BringupPhaseSchema = z
  .enum(['idle', 'init', 'up', 'supervising', 'down'])
  .describe('Coarse bring-up phase: init=building artifacts; up=render/daemons/power-on; supervising=ready+blocking.');

export const BringupStepSchema = z
  .enum([
    'build-live-img',
    'build-agent-img',
    'build-grub',
    'prefetch',
    'build-ipxe',
    'render',
    'daemons',
    'power-on',
    'ready',
    'tearing-down',
    'idle',
  ])
  .describe(
    'Fine bring-up step. The first nine are the ordered happy-path sequence (stepOrdinal indexes them); tearing-down/idle are off-sequence.',
  );

export const FleetHealthSchema = z
  .enum(['ready', 'degraded', 'coming-up', 'stopped', 'failed', 'disabled', 'idle'])
  .describe(
    'Fleet health: ready=all machines running and the boot chain serving; degraded=machines running but a spoke that serves them is down; coming-up=building/powering on; stopped=down (Start to bring up); failed=crashed; disabled=autoStart off; idle=never started.',
  );
// Mirrors local.host_os.Accel. libvirt has no `<domain type='tcg'>` — the engine renders software
// emulation as type='qemu', so 'tcg' names the accelerator here and never the domain type.
export const FleetAccelSchema = z
  .enum(['hvf', 'kvm', 'tcg'])
  .describe(
    'qemu accelerator: hvf on macOS, kvm on Linux hardware virtualization, tcg for software emulation when neither is available.',
  );

export type BringupPhase = z.infer<typeof BringupPhaseSchema>;
export type BringupStep = z.infer<typeof BringupStepSchema>;
export type FleetHealth = z.infer<typeof FleetHealthSchema>;
export type FleetAccel = z.infer<typeof FleetAccelSchema>;

export const FleetStatusSchema = z.object({
  health: FleetHealthSchema,
  phase: BringupPhaseSchema.nullable().describe('Current bring-up phase, or null when no progress is recorded.'),
  step: BringupStepSchema.nullable().describe('Current bring-up step, or null.'),
  label: z.string().nullable().describe('Human-readable current step, e.g. "building per-VM iPXE binary for cpu-3".'),
  node: z.string().nullable().describe('The node the current step is working on, if any.'),
  index: z.number().describe('1-based per-node sub-progress within the current step (0 if N/A).'),
  total: z.number().describe('Per-node total for the current step / fleet node count (0 if N/A).'),
  stepOrdinal: z.number().describe('0-based position of step in the happy-path sequence; -1 if off-sequence.'),
  stepCount: z.number().describe('Length of the happy-path bring-up sequence (drives the overall progress bar).'),
  elapsedSec: z.number().nullable().describe('Seconds since bring-up started, or null.'),
  machinesExpected: z
    .number()
    .describe('Number of nodes in the active fleet config that are meant to run; seed: none nodes are not counted.'),
  machinesRunning: z.number().describe('Number of fleet domains currently powered on.'),
  machinesDormant: z
    .number()
    .describe(
      'Number of seed: none nodes in the active fleet config — defined powered off and left for the hub to discover, so they sit outside machinesExpected.',
    ),
  machinesDormantOn: z
    .number()
    .describe(
      'Number of dormant nodes whose power is on — the hub powers a discoverable node on for an enrich, so they run outside machinesRunning.',
    ),
  accel: FleetAccelSchema.nullable().describe(
    'Accelerator the engine resolved for this fleet, or null when no progress record carries one. `tcg` emulates every CPU instruction in software, so boot and OS install run 5 to 20 times slower.',
  ),
  accelForced: z
    .boolean()
    .nullable()
    .describe(
      'Whether an explicit setting chose the accelerator rather than the host probe. Under `tcg` this separates a deliberate choice from a host that refused KVM — opposite problems with opposite remedies.',
    ),
  detail: z.string().describe('One-line human status for the card.'),
});
export type FleetStatus = z.infer<typeof FleetStatusSchema>;

/** Shared by the lab detail line and the dashboard ratio so both read the dormant tail the same way. */
export const dormantSuffix = (fleet: Pick<FleetStatus, 'machinesDormant' | 'machinesDormantOn'>): string => {
  if (fleet.machinesDormant <= 0) return '';
  const on = fleet.machinesDormantOn > 0 ? ` (${fleet.machinesDormantOn} on)` : '';
  return ` · ${fleet.machinesDormant} dormant${on}`;
};

export const StackStateSchema = z.object({
  datastoresUp: z.boolean().describe('All datastore containers are up'),
  datastores: z.array(DatastoreStatusSchema).describe('Per-container datastore state (postgres/redis/nginx/thanos)'),
  fleetProcesses: z
    .array(DatastoreStatusSchema)
    .describe('Fleet-plumbing processes (e.g. macOS virtqemud) — present only when process-compose reports them'),
  fleet: FleetStatusSchema.describe(
    'Composed fleet bring-up status (health + progress + machine counts) for the Fleet card.',
  ),
  fleetPending: FleetPendingSchema.optional().describe(
    'Desired-vs-applied fleet drift (banner on the Stack/Fleet tabs)',
  ),
});

export const ProcessEnvVarSchema = z.object({
  key: z.string(),
  value: z
    .string()
    .describe(
      'A secret-named key shows as *** (with ?reveal=true, a ***sha256:<8hex> (len N) fingerprint, never the raw value). A connection-string value under any other key always has its userinfo masked as scheme://***@host..., even with ?reveal=true.',
    ),
  secret: z.boolean().describe('Key matched the secret heuristic (password/token/secret/_key/DSN)'),
  origin: z
    .enum(['process', 'live-only'])
    .describe(
      "'process' = the rendered pc config's per-process env; 'live-only' = present in /proc but not configured (shell-inherited or an exec-time sidecar)",
    ),
});
export const ProcessEnvSchema = z.object({
  name: z.string().describe('process-compose process name'),
  source: z
    .enum(['configured', 'live'])
    .describe(
      "'configured' = parsed from the rendered process-compose config (cross-platform); 'live' = read from /proc/<pid>/environ (Linux, running, readable)",
    ),
  note: z
    .string()
    .optional()
    .describe('Why live was unavailable (macOS / sudo-owned / stopped), when source is configured'),
  livePid: z.number().int().optional().describe('pid whose /proc environ was read (source=live)'),
  liveComm: z.string().optional().describe('comm of that pid (source=live)'),
  vars: z.array(ProcessEnvVarSchema),
  driftKeys: z
    .array(z.string())
    .optional()
    .describe('Configured keys whose live value differs (only when source=live)'),
});
export type ProcessEnv = z.infer<typeof ProcessEnvSchema>;
export type ProcessEnvVar = z.infer<typeof ProcessEnvVarSchema>;

export const ApplyClassSchema = z
  .enum([
    'inert',
    'auto',
    'reload-hub',
    'reload-spoke',
    'redeploy',
    'fleet-op',
    'fleet-net',
    'rebind-recreate',
    'reslot',
    'zone-seed',
    'zone-roster',
    'datastore-reset',
  ])
  .describe(
    'What applying a change to this path costs. Ordered weakest to strongest by APPLY_CLASS_RANK, so a change set reports the strongest class any dirty path declares.',
  );
export type ApplyClass = z.infer<typeof ApplyClassSchema>;

/** rebind-recreate outranks redeploy because it is a superset; reslot outranks it in turn, since a slot
 *  move recreates everything AND claims a new port band. datastore-reset is highest: no button does it. */
export const APPLY_CLASS_RANK: Record<ApplyClass, number> = {
  inert: 0,
  auto: 1,
  'reload-hub': 3,
  'reload-spoke': 3,
  redeploy: 4,
  'fleet-op': 5,
  'fleet-net': 5,
  'zone-seed': 5,
  'rebind-recreate': 6,
  'zone-roster': 6,
  reslot: 7,
  'datastore-reset': 8,
};

export const StackKnobSchema = z.object({
  path: z
    .string()
    .describe(
      'Canonical Nix path — the one that resolves in `devenv eval` and the one BROKKR_CFG_ derives its variable name from. The key for every write.',
    ),
  env: z.string(),
  label: z.string(),
  default: z
    .string()
    .nullable()
    .describe('Pre-override value; null when the option declares none, which is not an empty string'),
  kind: z.enum(['text', 'select', 'number', 'bool']),
  options: z.array(z.string()).optional(),
  group: z.string().describe('UI sub-section (Logging, Workers, URLs, …)'),
  danger: z.boolean().optional().describe('Render the field in red — toggling it can break the stack'),
  info: z.string().optional().describe('Tooltip shown in an ⓘ bubble next to the field'),
  source: z
    .enum(['nix', 'derived', 'lab'])
    .optional()
    .describe(
      "Where `default` came from: 'nix' = the pre-override value the Nix knob catalog publishes, 'derived' = recomputed by the control center from a newer identity/origin edit the eval has not seen yet, 'lab' = the catalog declares no value for this knob",
    ),
  pinnedBy: z
    .string()
    .optional()
    .describe(
      'Environment variable holding this knob outside the overlay. While set, the field is not editable: the server drops a write to it into `rejected[]` rather than writing an override the pin would outrank',
    ),
  writable: z
    .boolean()
    .describe(
      'A typed writer owns this path, so a save can persist it. Derived from the writer rather than from the catalog `editable` flag, because the two disagree for stack.slot.',
    ),
});
export const ConfigTreeEntrySchema = z.object({
  path: z
    .string()
    .describe(
      'Canonical Nix path — `stackDefaults.hub.LOG_LEVEL`, `ports.postgres`, `lan.mode`. It resolves in `devenv eval`, it is the key putStackConfig writes, and BROKKR_CFG_ derives its variable name from it by replacing each dot with a double underscore.',
    ),
  label: z.string().describe('Human name for the knob, declared beside the option in Nix'),
  group: z.string().describe('UI sub-section the knob declares (Datastores, Logging, Fleet, …)'),
  description: z
    .string()
    .describe('Why the knob exists, written against the code that consumes it — the same text the editor shows'),
  value: z
    .string()
    .nullable()
    .describe(
      "Effective value as a string: the override where one is set, else the pre-override default. A secret reads as '***' and its real value is never sent. Null means the knob is declared and unset, which is not the same as an empty string.",
    ),
  default: z
    .string()
    .nullable()
    .describe('Pre-override value; null when the option declares none. A value differing from it is an override.'),
  overridden: z
    .boolean()
    .nullable()
    .describe(
      'Whether the effective value differs from the default. Null means it cannot be told apart — render the reason, never `default`.',
    ),
  valueDigest: z
    .string()
    .optional()
    .describe(
      'Comparison-only fingerprint of a secret value (sha256 prefix plus length). Present only for a secret, so an overridden secret is detectable without either value leaving the host.',
    ),
  defaultDigest: z.string().optional().describe('The same fingerprint for the default, for the same comparison'),
  writable: z
    .boolean()
    .describe('A typed writer owns this path. A false here means the UI must show the value and offer no control.'),
  kind: z
    .enum(['text', 'select', 'number', 'bool', 'port'])
    .describe('Widget the option type implies. Derived from the option, never declared beside it twice'),
  choices: z.array(z.string()).describe('Allowed values for a select, empty for every other kind'),
  danger: z.boolean().describe('Changing it can break the stack, so the field is marked whatever else it says'),
  applyClass: ApplyClassSchema.nullable().describe(
    'What applying a change to this path costs. It never decides editability — `writable` above is the only editability signal. Null means no rule owns the path, which the config-reference generator refuses for a writable knob.',
  ),
  definedIn: z
    .array(z.string())
    .describe(
      'Repo-relative files the Nix module system attributes this value to — real definition sites, never a scan of file text',
    ),
  pinnedBy: z
    .string()
    .optional()
    .describe('Environment variable holding this path outside the overlay; absent when nothing pins it'),
  secret: z.boolean().describe('The knob is declared sensitive, so `value` above is masked'),
  portable: z
    .boolean()
    .optional()
    .describe('A scenario bundle may carry this value: not secret, not slot- or host-specific. Absent means portable'),
});
export type ConfigTreeEntry = z.infer<typeof ConfigTreeEntrySchema>;

export const RejectedEntrySchema = z.object({
  path: z.string().describe('Canonical path the save did not write'),
  reason: z
    .enum([
      'not-catalogued',
      'no-writer',
      'pinned',
      'not-coercible',
      'slot-move-drops-entries',
      'no-overlay-line',
      'tombstoned',
    ])
    .describe('Why it was dropped, so the UI names the cause rather than only the key'),
  detail: z.string().optional().describe('The variable holding a pinned path, or the kind a value failed to coerce to'),
});
export type RejectedEntry = z.infer<typeof RejectedEntrySchema>;

export const StackPendingSchema = z.object({
  seeded: z
    .boolean()
    .describe('False when the devenv eval seed failed. Every count below then reads null rather than zero.'),
  savedNotApplied: z
    .object({
      paths: z
        .array(z.string())
        .describe('Canonical paths whose overlay value differs from what the last apply of their class read'),
      classes: z.array(ApplyClassSchema).describe('Distinct apply classes those paths declare'),
    })
    .describe(
      'Work already persisted and still waiting on an apply action, measured against the applied snapshot on disk, so it survives a control-center restart',
    ),
  strongestClass: ApplyClassSchema.nullable().describe(
    'Highest-ranked class among savedNotApplied, or null when clean',
  ),
  rebindArmed: z
    .boolean()
    .describe('A port, lan.* or osLayerCache change is pending, so a plain reload cannot pick it up'),
  restart: RestartStateSchema.describe('The detached-restart marker, so a failed or stale restart never reads as idle'),
  resetRequired: z
    .array(z.string())
    .describe('Paths whose change needs a datastore reset. The reinit op performs one, behind a destructive gate.'),
  zoneSteps: z
    .array(ZoneStepSchema)
    .describe(
      'Ordered steps the zone-seed op runs, for the row disclosure. Empty when no zone-seed work is outstanding.',
    ),
  unknownSince: z
    .string()
    .nullable()
    .describe(
      'ISO timestamp of an overlay write the control center has not re-read yet, so `savedNotApplied` does not reflect it. The read that reports it starts the re-read; null once the overlay on disk is the one pending was measured from.',
    ),
});
export type StackPending = z.infer<typeof StackPendingSchema>;

export const ConfigTreeSchema = z.object({
  seeded: z
    .boolean()
    .describe('False when the devenv eval seed failed: `entries` is empty rather than a guess at the live config'),
  entries: z.array(ConfigTreeEntrySchema).describe('Every knob the Nix module system declares, sorted by path'),
});
export type ConfigTree = z.infer<typeof ConfigTreeSchema>;

export const StackPortSchema = z.object({ label: z.string(), value: z.string(), note: z.string().optional() });
export const ServicePortSchema = z.object({
  key: z.string().describe('config.ports key (nginx, postgres, redis, redfish, vbmc, thanos*)'),
  path: z.string().describe('Canonical Nix path — `ports.<key>`, the key a write uses'),
  group: z
    .string()
    .describe(
      'Topic the port declares in Nix (Datastores, Boot/cache, Email, Observability, Fleet), so the grid groups',
    ),
  label: z.string(),
  value: z.number().int().min(1).max(65535),
  info: z.string().optional().describe('Tooltip — e.g. apply caveats for vbmc/redfish'),
  readOnly: z
    .boolean()
    .optional()
    .describe(
      'When true the port is shown for reference only and cannot be edited (loopback-only observability sink ports)',
    ),
});
export const IdentityConfigSchema = z.object({
  pg: z.object({ user: z.string(), password: z.string(), db: z.string() }),
  orgId: z.string(),
  redis: z
    .object({
      password: z
        .string()
        .describe(
          'Redis `default`-user password, applied as requirepass and carried in every derived REDIS_URL. Masked on read like identity.pg.password.',
        ),
    })
    .describe('Redis credential lan.datastoreAuth turns on. Only consulted under lan.mode "direct".'),
  mailpit: z
    .object({
      password: z
        .string()
        .describe(
          'Mailpit UI/API password, as HTTP basic auth for the user `brokkr`. Masked on read like identity.pg.password.',
        ),
    })
    .describe('Mailpit credential lan.datastoreAuth turns on. Only consulted under lan.mode "direct".'),
});
export const OsLayerCacheSchema = z.object({ originHost: z.string(), resolvers: z.string() });
/** One DNS label: alphanumeric with internal hyphens, at most 63 chars. */
const LABEL = '[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?';
const HOSTNAME_RE = new RegExp(`^(?=.{1,253}\\.?$)${LABEL}(?:\\.${LABEL})*\\.?$`);

export const isHostname = (s: string): boolean => {
  if (!HOSTNAME_RE.test(s)) return false;
  // RFC 1123: the last label may not be all digits, which is what keeps 256.1.1.1 from passing here
  // as a hostname after isIpv4 has already refused it.
  const labels = s.replace(/\.$/, '').split('.');
  return !/^\d+$/.test(labels.at(-1) ?? '');
};

/** Accepts the compressed, full and IPv4-tailed forms. No zone id: `%eth0` is legal in a URL host
 *  but never in a bind address, and the `%` would survive into a shell word. */
export const isIpv6 = (s: string): boolean => {
  if (!/^[0-9a-fA-F:.]+$/.test(s) || s.includes(':::')) return false;
  const halves = s.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((half) => (half === '' ? [] : half.split(':')));
  if (groups.some((g) => g === '')) return false;
  const tail = groups[groups.length - 1];
  const tailIsIpv4 = tail !== undefined && tail.includes('.');
  if (groups.slice(0, -1).some((g) => g.includes('.'))) return false;
  if (tailIsIpv4 && !isIpv4(tail)) return false;
  const hextets = tailIsIpv4 ? groups.slice(0, -1) : groups;
  if (hextets.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return false;
  const width = hextets.length + (tailIsIpv4 ? 2 : 0);
  return halves.length === 2 ? width <= 7 : width === 8;
};

/** Empty means every interface under `direct`. A literal only: a name resolves to several addresses,
 *  one of which the loopback entry beside it then binds twice. */
export const isBindAddress = (s: string): boolean => s === '' || isIpv4(s) || isIpv6(s);

/** The browser-facing name, which never reaches a socket and so may be a hostname. */
export const isPublicHost = (s: string): boolean => s === '' || isIpv4(s) || isIpv6(s) || isHostname(s);

export const LanModeSchema = z
  .enum(['loopback', 'direct', 'fronted'])
  .describe(
    'How this stack is reached. `loopback` binds 127.0.0.1 and trusts loopback callers. `direct` binds the LAN in cleartext and makes off-loopback callers present a token. `fronted` keeps every listener on loopback for a terminator you run yourself and makes every caller present a token, loopback included.',
  );
export type LanMode = z.infer<typeof LanModeSchema>;
export const LanConfigSchema = z.object({
  mode: LanModeSchema.describe('Effective config.lan.mode — the knob that decides both the bind host and the trust'),
  bindAddress: z
    .string()
    .describe(
      'Single address the `direct` listeners bind instead of every interface. An IPv4 or IPv6 literal only, because it reaches a socket. Empty means 0.0.0.0 under `direct`, and nothing binds outward under `fronted` or `loopback`.',
    ),
  publicHost: z
    .string()
    .describe(
      'Host a browser reaches this stack at under `direct` or `fronted`. It never reaches a socket, so unlike bindAddress it takes a name. It shapes the browser-facing URLs and the dev servers Host allowlist. Empty falls back to bindAddress, then to localhost.',
    ),
  datastoreAuth: z
    .boolean()
    .describe(
      'Whether off-loopback datastore clients must present a credential under `direct`: Postgres scram-sha-256, a Redis requirepass, Mailpit basic auth, and Thanos receive pinned back to loopback. Only Postgres keeps loopback trust, because pg_hba is per-source; a Redis requirepass is connection-global and has no per-source form.',
    ),
  expose: z
    .boolean()
    .describe(
      'Deprecated alias kept so an existing stack.local.nix still evaluates: true implies mode "direct". Readable and writable, but set mode instead — it also reaches the `fronted` posture this boolean cannot express.',
    ),
});
export const TelemetryConfigSchema = z.object({
  enable: z
    .boolean()
    .describe(
      'Bring up the local OTEL sink (OTel collector → Tempo, span-metrics to the existing Thanos, Grafana UI) and point hub/spoke tracing at it; default false',
    ),
});
export const StackConfigSchema = z.object({
  seeded: z
    .boolean()
    .describe(
      'False when the devenv eval seed failed: every value below is a bare default rather than the live stack.local.nix, so a save built from them would erase the real overlay. The server refuses such a write with 503; the editor must not submit one.',
    ),
  knobs: z.object({ hub: z.array(StackKnobSchema), spoke: z.array(StackKnobSchema) }),
  ports: z.object({ hub: z.array(StackPortSchema), spoke: z.array(StackPortSchema) }),
  servicePorts: z.array(ServicePortSchema).describe('Editable datastore/service ports (effective values)'),
  values: z.object({ hub: z.record(z.string(), z.string()), spoke: z.record(z.string(), z.string()) }),
  topology: z
    .object({
      zones: z.number().int().nonnegative().describe('Zones the fleet declares, counted from the eval'),
      bridges: z.number().int().nonnegative().describe('Bridge processes across every zone, counted from the eval'),
    })
    .describe(
      'Measured, not requested. It replaces stackCounts, which was an editable stepper nothing consumed: the number that decides spoke count is fleet.zones.<z>.bridges.',
    ),
  slot: StackSlotSchema,
  identity: IdentityConfigSchema,
  osLayerCache: OsLayerCacheSchema,
  lan: LanConfigSchema.describe(
    'Network posture — the mode, the bind address, the datastore-credential flag, and the deprecated expose alias',
  ),
  telemetry: TelemetryConfigSchema.describe('Local OTEL sink toggle + Grafana quick-link (config.telemetry.enable)'),
});
export type StackConfig = z.infer<typeof StackConfigSchema>;
export type StackKnob = z.infer<typeof StackKnobSchema>;

export const RepoBranchSchema = z.object({
  branch: z
    .string()
    .nullable()
    .describe('Current branch name from `git rev-parse --abbrev-ref HEAD`; null when detached or unreadable'),
  error: z
    .string()
    .nullable()
    .describe(
      'Reason the branch could not be read or applied (missing path, not a git repo, detached HEAD, dirty tree, …)',
    ),
});
export type RepoBranch = z.infer<typeof RepoBranchSchema>;

export const BranchCheckoutResultSchema = RepoBranchSchema.extend({
  ccRebuildRequired: z
    .boolean()
    .describe(
      'True when the checkout left the control-center build stale (new HEAD ≠ running build sha) — rebuild + restart the lab API before driving destructive ops',
    ),
});
export type BranchCheckoutResult = z.infer<typeof BranchCheckoutResultSchema>;

export const BranchNameSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(
    /^[A-Za-z0-9](?:[A-Za-z0-9._/-]*[A-Za-z0-9_-])?$/,
    'branch must start alphanumeric and use only [A-Za-z0-9._/-] (no trailing "." or "/")',
  )
  .refine((s) => !s.includes('..'), 'branch must not contain ".."')
  .describe(
    "Conservative subset of valid git ref names — blocks option injection (no leading '-'), traversal ('..'), whitespace, and control characters; full git ref rules are enforced by git itself and surface in RepoBranch.error",
  );
