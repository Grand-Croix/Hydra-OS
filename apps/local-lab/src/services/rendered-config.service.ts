import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { dump as dumpYaml, load as loadYaml } from 'js-yaml';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { getErrorMessage, isRecord } from '@repo/utils';
import { parseBoundary, RenderedConfigSchema } from '../common/pc-schemas';
import { SingleFlightCache } from '../common/single-flight-cache';
import { APPLY_SCOPE_ALL, CONTROL_NAMESPACE, describeApplyScope, inApplyScope, type ApplyScope } from './apply-scope';
import { parseEnvEntries, stripQuoted } from './env-entries';
import { mtimeOrNull } from './init-task-facts';
import {
  canonicalJson,
  differsOnlyByTaskFile,
  EXTENDED_SPEC_FIELDS,
  REWRITTEN_SPEC_FIELDS,
  specFieldDiff,
  specMatchesRunning,
  swapDiffSet,
} from './mode-drift';
import { devenvRoot } from './paths';
import { ProcessComposeClient, type PcProcessConfig, type ProjectUpdate } from './process-compose.client';

const execFileP = promisify(execFile);

const DEPS_RETRY_COOLDOWN_MS = 30_000;

export const RENDER_TIMEOUT_MS = 300_000;
// a --refresh-eval-cache build re-evaluates the whole devenv from scratch
export const FORCED_RENDER_TIMEOUT_MS = 900_000;

export type FleetRestage = { path: string } | { error: string };

const FLEET_NAMESPACE = 'fleet';
const INFRA_NAMESPACES = ['datastore', FLEET_NAMESPACE];

/** A process block in rendered-yaml form and the project-level environment of the file it came from. */
type Baseline = { spec: Record<string, unknown>; projectEnv: string[] };

/** A submitted spec and whether its environment already carries the project block, which the drift
 *  check must then not prepend a second time. */
type Pinned = { spec: Record<string, unknown>; envIncludesProject: boolean };

/** The source spec of a pinned or revived process, for the fields the daemon rewrites in its report. */
type PinSource = { baseline: Record<string, unknown>; envIncludesProject: boolean };

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((e): e is string => typeof e === 'string') : []);

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The fields `project update` would see move between a submitted spec and the running process, with
 *  `projectEnv` as the project block the daemon puts in front of the spec's own environment. */
function runningFieldDrift(spec: Record<string, unknown>, projectEnv: string[], info: PcProcessConfig): string[] {
  const fields: string[] = [];
  if (spec.command !== info.command) fields.push('command');
  if (!sameList([...projectEnv, ...strList(spec.environment)], info.environment ?? [])) fields.push('environment');
  for (const [yamlKey, liveKey] of EXTENDED_SPEC_FIELDS)
    if (canonicalJson(spec[yamlKey]) !== canonicalJson(info[liveKey])) fields.push(yamlKey);
  return fields;
}

const rewrittenFields = (from: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(REWRITTEN_SPEC_FIELDS.map((key) => [key, from[key]]));

export const isServiceNamespace = (ns: string): boolean => ns.length > 0 && !INFRA_NAMESPACES.includes(ns);
export const isRollableService = (ns: string): boolean => isServiceNamespace(ns) && ns !== 'control';

export const datastoreIds = (catalog: Map<string, CatalogEntry>): string[] =>
  [...catalog].filter(([, c]) => c.namespace === 'datastore').map(([id]) => id);

// Per-process derivation from the rendered process-compose config: namespace→group, description→label,
// readiness-probe port (null for exec-probed datastores), disabled flag, and the LAB_WEB_UI web-UI descriptor.
export type CatalogEntry = {
  namespace: string;
  label: string;
  port: number | null;
  disabled: boolean;
  webUi?: { label: string; path: string; port: number; loopback: boolean };
  features?: string[];
};

export const SERVICE_FEATURE_FLAGS: ReadonlyArray<{ env: string; label: string }> = [
  { env: 'TFTP_ENABLED', label: 'TFTP' },
  { env: 'BRIDGE_IPXE_BUILDS_STRICT', label: 'iPXE strict' },
];

export const featuresFromEnv = (env: ReadonlyMap<string, string>): string[] =>
  SERVICE_FEATURE_FLAGS.filter((f) => (env.get(f.env) ?? '').toLowerCase() === 'true').map((f) => f.label);

/** The pin holds every out-of-scope spec at its running value, so a recreate or removal the daemon
 *  reports there means a field the pin does not copy still differs — the apply must not pass. */
export function movedBeyondScope(update: ProjectUpdate, scope: ApplyScope, namespaces: Map<string, string>): string[] {
  const moved = (names: string[], verb: string): string[] =>
    names
      .filter((name) => !inApplyScope(scope, name, namespaces.get(name) ?? ''))
      .map(
        (name) =>
          `${namespaces.get(name) === CONTROL_NAMESPACE ? 'control' : 'out-of-scope'} process ${name} was ${verb}`,
      );
  return [...moved(update.updated, 'recreated'), ...moved(update.removed, 'removed')];
}

export function resolveCatalog(
  name: string,
  catalog: Map<string, CatalogEntry>,
): { base: string; entry: CatalogEntry; replica: number } | null {
  const direct = catalog.get(name);
  if (direct) return { base: name, entry: direct, replica: 0 };
  const m = /^(.*)-(\d+)$/.exec(name);
  if (m) {
    const entry = catalog.get(m[1]);
    if (entry) return { base: m[1], entry, replica: Number(m[2]) };
  }
  return null;
}

/** LAB_WEB_PATH → a link path with a guaranteed leading slash ("" → "/", "grafana" → "/grafana"). */
function normalizeWebPath(raw: string | undefined): string {
  const path = raw || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/** LOCAL_FLEET_SOURCE (/nix/store …fleet.yml) + LOCAL_FLEET_PATH (…fleet.yaml) parsed from the rendered
 *  config's env entries — top-level + per-process; read/parse failure or ill-formed markers degrade to null. */
export function extractFleetPaths(cfgPath: string): { source: string; path: string } | null {
  let doc: unknown;
  try {
    doc = loadYaml(readFileSync(cfgPath, 'utf8'));
  } catch (e) {
    new Logger('extractFleetPaths').debug(`rendered config unreadable (${cfgPath}): ${getErrorMessage(e)}`);
    return null;
  }
  if (!isRecord(doc)) return null;
  const candidates: string[] = [...strList(doc.environment)];
  const procs = isRecord(doc.processes) ? doc.processes : {};
  for (const spec of Object.values(procs)) {
    if (isRecord(spec)) candidates.push(...strList(spec.environment));
  }
  const env = new Map<string, string>();
  for (const [k, v] of parseEnvEntries(candidates)) env.set(k.trim(), stripQuoted(v));
  const source = env.get('LOCAL_FLEET_SOURCE');
  const path = env.get('LOCAL_FLEET_PATH');
  if (!source || !path) return null;
  if (!/^\/nix\/store\/[^\s"',]+fleet\.yml$/.test(source)) return null;
  if (!/^[^\s"',]+fleet\.yaml$/.test(path)) return null;
  return { source, path };
}

/** One reused path, never a per-apply mkdtemp: the submitted config carries every process's fully
 *  resolved environment (datastore DSNs included) and must not accumulate in the system temp dir. */
function overlayConfigPath(): string {
  const state = process.env.DEVENV_STATE;
  return join(state ? join(state, 'lab') : tmpdir(), 'overlay-process-compose.yaml');
}

function submittedProcessNames(cfgPath: string): Set<string> {
  const doc = loadYaml(readFileSync(cfgPath, 'utf8'));
  if (!isRecord(doc) || !isRecord(doc.processes)) return new Set();
  return new Set(Object.keys(doc.processes));
}

@Injectable()
export class RenderedConfigService implements OnModuleInit {
  private readonly log = new Logger(RenderedConfigService.name);

  private readonly devenvRoot = devenvRoot();

  // devenv build rendered-config path (full Nix eval); writeOverlay invalidates it, TTL backs out-of-band
  // edits, maxAttempts>1 forces a rebuild on a mid-build overlay write so callers never get a pre-overlay path.
  private readonly renderedConfigCache: SingleFlightCache<string>;
  // process→depends_on graph driving the `blocked` health state; degrades to "no deps" (never blocked)
  // on a read failure so a cold `devenv build` can't stall the status poll; applyOverlay invalidates it.
  private readonly dependsGraphCache: SingleFlightCache<Record<string, string[]>>;
  // {id → CatalogEntry} grouping source of truth; THROWS on a read failure (render paths degrade via
  // catalogOrEmpty, mutating ops must fail loudly); applyOverlay invalidates it.
  private readonly catalogCache: SingleFlightCache<Map<string, CatalogEntry>>;

  // One apply at a time: the submitted config is a single reused path, so two concurrent applies
  // would let one validate its own file and then hand projectUpdate the other's.
  private applyLock: Promise<void> = Promise.resolve();

  // armed by a mode-flip overlay write; the next rendered-config build inserts --refresh-eval-cache
  // (stack.local.nix is a conditional import the devenv eval cache doesn't track).
  private forceRefreshEval = false;

  constructor(private readonly pc: ProcessComposeClient) {
    this.renderedConfigCache = new SingleFlightCache<string>({
      load: () => this.loadRenderedConfigPath(),
      ttlMs: 30_000,
      maxAttempts: 3,
      staleMessage: 'rendered config kept changing under concurrent overlay writes — aborting to avoid stale snapshot',
    });
    this.dependsGraphCache = new SingleFlightCache<Record<string, string[]>>({
      load: () => this.loadDependsGraph(),
      cooldownMs: DEPS_RETRY_COOLDOWN_MS,
      degrade: () => ({}),
      onError: (e) =>
        this.log.warn(
          `depends-on graph unavailable (no blocked detection for ${DEPS_RETRY_COOLDOWN_MS / 1000}s): ${getErrorMessage(e)}`,
        ),
    });
    this.catalogCache = new SingleFlightCache<Map<string, CatalogEntry>>({
      load: () => this.loadCatalog(),
      cooldownMs: DEPS_RETRY_COOLDOWN_MS,
      cooldownMessage: 'process catalog unavailable — recent devenv build failure (cooling down)',
      onError: (e) =>
        this.log.warn(
          `catalog unavailable (render degrades to empty; no rebuild for ${DEPS_RETRY_COOLDOWN_MS / 1000}s): ${getErrorMessage(e)}`,
        ),
    });
  }

  onModuleInit(): void {
    void this.dependsGraph();
    void this.catalog().catch(() => {});
  }

  async dependsGraph(): Promise<Record<string, string[]>> {
    return this.dependsGraphCache.get();
  }

  /** The build+parse behind dependsGraph — throws on any read failure; the cache degrades that to an
   *  empty graph + a retry cooldown so a persistent failure stops re-spawning `devenv build` per poll. */
  private async loadDependsGraph(): Promise<Record<string, string[]>> {
    const cfgPath = await this.renderedConfigPath();
    const doc = parseBoundary(
      RenderedConfigSchema,
      loadYaml(readFileSync(cfgPath, 'utf8')),
      'rendered config (depends-on graph)',
    );
    const graph: Record<string, string[]> = {};
    for (const [name, p] of Object.entries(doc.processes ?? {})) graph[name] = Object.keys(p.depends_on ?? {});
    return graph;
  }

  /** Rendered process-compose config store path; `devenv build` re-evals the source and nix caches it,
   *  so a repeat build with no source change is a cheap store lookup. */
  async renderedConfigPath(): Promise<string> {
    return this.renderedConfigCache.get();
  }

  /** refreshEvalCache (explicit or the armed forceRefreshEval one-shot) inserts --refresh-eval-cache so a
   *  mode flip doesn't render a stale eval — stack.local.nix is a conditional import the eval cache misses. */
  private async loadRenderedConfigPath(opts: { refreshEvalCache?: boolean; timeoutMs?: number } = {}): Promise<string> {
    const refreshEvalCache = opts.refreshEvalCache || this.forceRefreshEval;
    this.forceRefreshEval = false;
    const args = [
      'build',
      ...(refreshEvalCache ? ['--refresh-eval-cache'] : []),
      'process.managers.process-compose.configFile',
    ];
    const { stdout } = await execFileP('devenv', args, {
      cwd: this.devenvRoot,
      timeout: opts.timeoutMs ?? RENDER_TIMEOUT_MS,
    });
    const cfgPath = JSON.parse(stdout)['process.managers.process-compose.configFile'];
    if (typeof cfgPath !== 'string') throw new Error(`unexpected devenv build output: ${stdout.slice(0, 200)}`);
    return cfgPath;
  }

  /** Forced render for the fleet-apply/mode-flip paths: always builds now, and primes the cache so
   *  subsequent renderedConfigPath/catalog/deps reads serve the fresh path instead of a stale one. */
  async buildRenderedConfig(opts: { refreshEvalCache?: boolean; timeoutMs?: number } = {}): Promise<string> {
    return this.renderedConfigCache.prime(() => this.loadRenderedConfigPath(opts));
  }

  /** {id → CatalogEntry} for every process in the rendered pc config; also the offline roster source.
   *  THROWS on a read failure — render-only callers use catalogOrEmpty(); mutating ops must fail loudly. */
  async catalog(): Promise<Map<string, CatalogEntry>> {
    return this.catalogCache.get();
  }

  /** The build+parse behind catalog — throws on any read failure; the cache negatively-caches that for
   *  DEPS_RETRY_COOLDOWN_MS so a persistent failure doesn't re-spawn a build on every status poll. */
  private async loadCatalog(): Promise<Map<string, CatalogEntry>> {
    const cfgPath = await this.renderedConfigPath();
    const doc = parseBoundary(
      RenderedConfigSchema,
      loadYaml(readFileSync(cfgPath, 'utf8')),
      'rendered config (catalog)',
    );
    const out = new Map<string, CatalogEntry>();
    for (const [name, p] of Object.entries(doc.processes ?? {})) {
      const probePort = p.readiness_probe?.http_get?.port ?? null;
      // Port falls back to the readiness probe, so an exec-probed datastore UI (mailpit) must set LAB_WEB_PORT.
      const env = parseEnvEntries(p.environment ?? []);
      const uiLabel = env.get('LAB_WEB_UI');
      const webUi = uiLabel
        ? {
            label: uiLabel,
            path: normalizeWebPath(env.get('LAB_WEB_PATH')),
            port: Number(env.get('LAB_WEB_PORT')) || (probePort ?? 0),
            loopback: env.get('LAB_WEB_LOOPBACK') === 'true',
          }
        : undefined;
      out.set(name, {
        namespace: p.namespace ?? '',
        label: p.description ?? name,
        port: probePort,
        disabled: !!p.disabled,
        webUi,
        features: featuresFromEnv(env),
      });
    }
    return out;
  }

  /** Degrades to an empty map — mutating ops must NOT use this. */
  async catalogOrEmpty(): Promise<Map<string, CatalogEntry>> {
    try {
      return await this.catalog();
    } catch {
      return new Map();
    }
  }

  /** `scope` names what this apply may recreate: `project update` recreates every process whose
   *  spec moved, and the global --task-file hash moves all of them at once. */
  async applyOverlay(cfgPath?: string, scope: ApplyScope = APPLY_SCOPE_ALL): Promise<string | null> {
    const prior = this.applyLock;
    let release!: () => void;
    this.applyLock = new Promise<void>((resolve) => (release = resolve));
    await prior;
    try {
      return await this.applyOverlayLocked(cfgPath, scope);
    } finally {
      release();
    }
  }

  private async applyOverlayLocked(cfgPath: string | undefined, scope: ApplyScope): Promise<string | null> {
    const rendered = cfgPath ?? (await this.renderedConfigPath());
    const { path, namespaces, baselines } = await this.pinOutOfScope(rendered, scope);
    await this.refuseSwapBeyondScope(path, scope, namespaces);
    await this.refuseSpecDrift(path, scope, baselines);
    const update = await this.pc.projectUpdate(path);
    this.renderedConfigCache.invalidate();
    // the config (depends_on graph + namespaces/labels, incl. a process this apply adds — which the
    // supervisor supervises but cannot start, its task list being fixed at bring-up) may have changed
    this.dependsGraphCache.invalidate();
    this.catalogCache.invalidate();
    this.log.log(`applied stack overlay (${path}) scoped to ${describeApplyScope(scope)}`);
    // the rendered config, never the pinned one: LOCAL_FLEET_SOURCE lives on the out-of-scope fleet
    // process, so staging from the pin would copy the running topology back over a newer one
    const staged = await this.stageFleetYaml(rendered, { logSuccess: true, failMessage: 'fleet yaml refresh failed' });
    // judged after the staging: the daemon already holds this config either way
    const moved = movedBeyondScope(update, scope, namespaces);
    if (moved.length > 0)
      throw new Error(`the ${describeApplyScope(scope)} apply moved what it was told to keep: ${moved.join('; ')}`);
    return staged;
  }

  /** The config to submit, each pinned process's source spec, and the namespace of every process it
   *  may recreate OR delete — a render that drops a supervised process is judged too. */
  private async pinOutOfScope(
    cfgPath: string,
    scope: ApplyScope,
  ): Promise<{ path: string; namespaces: Map<string, string>; baselines: Map<string, PinSource> }> {
    const doc = loadYaml(readFileSync(cfgPath, 'utf8'));
    const namespaces = new Map<string, string>();
    const baselines = new Map<string, PinSource>();
    if (!isRecord(doc) || !isRecord(doc.processes))
      throw new Error(`overlay apply refused: ${cfgPath} declares no processes map`);
    const processes = doc.processes;
    const renderedProjectEnv = strList(doc.environment);
    const supervised = new Set((await this.pc.listAll()).map((p) => p.name));
    // Nothing supervised while the render declares processes is a failed read, not an empty stack.
    // Pinning would then cover nothing and the raw render would recreate every process that moved.
    if (supervised.size === 0 && Object.keys(processes).length > 0)
      throw new Error(
        'overlay apply refused: process-compose reported no supervised processes — retry once it answers',
      );
    const pinned: string[] = [];
    const revived: string[] = [];
    for (const name of new Set([...Object.keys(processes), ...supervised])) {
      const spec = processes[name];
      if (isRecord(spec)) {
        const namespace = typeof spec.namespace === 'string' ? spec.namespace : '';
        namespaces.set(name, namespace);
        // a process the daemon does not run yet has no spec to preserve, and recreating it kills nothing
        if (!supervised.has(name)) continue;
        if (inApplyScope(scope, name, namespace)) {
          const kept =
            scope.kind === 'all' &&
            namespace === FLEET_NAMESPACE &&
            (await this.unmovedFleet(name, spec, renderedProjectEnv));
          if (kept) {
            processes[name] = this.pinnedSpec(kept.baseline, renderedProjectEnv, kept.info).spec;
            pinned.push(name);
          }
          continue;
        }
        const { info } = await this.runningSpec(name, scope);
        // the daemon rewrites probes, shutdown and availability in its report, so only the file it was
        // given round-trips them: a spec rebuilt from processInfo recreates the process it meant to keep
        const baseline = await this.daemonSpec(name, info, renderedProjectEnv);
        if (!baseline)
          throw new Error(
            `overlay apply refused: cannot source the spec ${name} was started with — neither ${overlayConfigPath()} nor the bring-up config still describes it, and pinning it from its normalized report would recreate it outside the ${describeApplyScope(scope)} scope`,
          );
        const pin = this.pinnedSpec(baseline, renderedProjectEnv, info);
        processes[name] = pin.spec;
        baselines.set(name, { baseline: baseline.spec, envIncludesProject: pin.envIncludesProject });
        pinned.push(name);
        continue;
      }
      if (!supervised.has(name)) continue;
      const { info, command } = await this.runningSpec(name, scope);
      const namespace = typeof info.namespace === 'string' ? info.namespace : '';
      namespaces.set(name, namespace);
      // dropping an in-scope process is the legitimate removal this apply is allowed to make
      if (inApplyScope(scope, name, namespace)) continue;
      const revive = this.reviveDropped(name, info, command, scope);
      processes[name] = revive.spec;
      baselines.set(name, revive.baseline);
      revived.push(name);
    }
    const covered = new Set([...pinned, ...revived]);
    const missed = [...supervised].filter((n) => !inApplyScope(scope, n, namespaces.get(n) ?? '') && !covered.has(n));
    if (missed.length > 0) throw new Error(`overlay apply refused: the pin did not cover ${missed.join(', ')}`);
    if (pinned.length === 0 && revived.length === 0) {
      this.log.log(`overlay scoped to ${describeApplyScope(scope)}: nothing out of scope to pin`);
      return { path: cfgPath, namespaces, baselines };
    }
    const path = overlayConfigPath();
    mkdirSync(dirname(path), { recursive: true });
    // tmp+rename like stageFleetYaml: a partial write here is what lastAppliedSpec reads to revive a
    // dropped process, so a crash mid-write would block the next apply until the file is deleted.
    const tmp = `${path}.tmp`;
    rmSync(tmp, { force: true });
    writeFileSync(tmp, dumpYaml(doc, { lineWidth: -1, noRefs: true }), { mode: 0o600 });
    renameSync(tmp, path);
    this.log.log(
      `overlay scoped to ${describeApplyScope(scope)}: pinned ${pinned.length} process(es) to their running spec` +
        (revived.length > 0 ? `, kept ${revived.join(', ')} the render no longer declares` : ''),
    );
    return { path, namespaces, baselines };
  }

  /** A copy of the baseline block: the render's own project environment applies to it too, so when
   *  that differs from the baseline's, the block carries the baseline's project entries first. */
  private pinnedSpec(baseline: Baseline, renderedProjectEnv: string[], info: PcProcessConfig): Pinned {
    const spec = structuredClone(baseline.spec);
    const envIncludesProject = !sameList(renderedProjectEnv, baseline.projectEnv);
    if (envIncludesProject) spec.environment = [...baseline.projectEnv, ...strList(spec.environment)];
    if (info.disabled === true) spec.disabled = true;
    else if (spec.disabled === true) delete spec.disabled;
    return { spec, envIncludesProject };
  }

  /** Under Redeploy the fleet supervisor is in scope, but recreating it SIGTERMs it into `fleet down`;
   *  a render that moved only the shared task-file hash has nothing for it to pick up. */
  private async unmovedFleet(
    name: string,
    spec: Record<string, unknown>,
    renderedProjectEnv: string[],
  ): Promise<{ baseline: Baseline; info: PcProcessConfig } | null> {
    let info: PcProcessConfig;
    try {
      info = await this.pc.processInfo(name);
    } catch (e) {
      this.log.warn(`cannot read the running spec of ${name} (${getErrorMessage(e)}) — the apply recreates it`);
      return null;
    }
    const baseline = await this.daemonSpec(name, info, renderedProjectEnv);
    return baseline && differsOnlyByTaskFile(spec, baseline.spec) ? { baseline, info } : null;
  }

  /** The spec the daemon was last given for `name`: the overlay while it is newer than the daemon and
   *  matches the process on every drift-checked field, else the config the daemon was started with. */
  private async daemonSpec(
    name: string,
    info: PcProcessConfig,
    renderedProjectEnv: string[],
  ): Promise<Baseline | null> {
    const started = this.pc.socketMtimeMs();
    const written = mtimeOrNull(overlayConfigPath());
    // after a recreate the daemon holds the bring-up probe, shutdown and availability, which no
    // running-process check can see
    if (started !== null && written !== null && written < started) {
      this.log.warn(`${overlayConfigPath()} predates the running daemon — sourcing ${name} from the bring-up config`);
      return this.bringUpSpec(name, info);
    }
    const applied = this.lastAppliedSpec(name, info);
    if (applied) {
      // the overlay file outlives a stack recreate, so its hash-normalized match can carry a stale --task-file
      const pin = this.pinnedSpec(applied, renderedProjectEnv, info);
      const drift = runningFieldDrift(pin.spec, pin.envIncludesProject ? [] : renderedProjectEnv, info);
      if (drift.length === 0) return started === null ? this.unambiguousSpec(name, info, applied) : applied;
      this.log.warn(
        `${overlayConfigPath()} pins ${name} with ${drift.join(', ')} the running process no longer has — sourcing it from the bring-up config`,
      );
    }
    return this.bringUpSpec(name, info);
  }

  /** With the daemon's start unknown, the overlay and the bring-up config both fit the running
   *  process, so they must agree on the fields its report cannot confirm. */
  private async unambiguousSpec(name: string, info: PcProcessConfig, applied: Baseline): Promise<Baseline | null> {
    const bringUp = await this.bringUpSpec(name, info);
    if (!bringUp) return applied;
    const fields = specFieldDiff(rewrittenFields(applied.spec), rewrittenFields(bringUp.spec));
    if (fields.length === 0) return applied;
    this.log.warn(
      `cannot tell whether ${overlayConfigPath()} or the bring-up config holds the running ${name}: the daemon start is unreadable and they differ on ${fields.join(', ')}`,
    );
    return null;
  }

  private async bringUpSpec(name: string, info: PcProcessConfig): Promise<Baseline | null> {
    let files: string[];
    try {
      files = await this.pc.projectConfigFiles();
    } catch (e) {
      this.log.warn(`cannot read the config process-compose was started with: ${getErrorMessage(e)}`);
      return null;
    }
    return files[0] ? this.specFromConfig(files[0], name, info) : null;
  }

  /** Both failures are refusals: the alternative is submitting a config that recreates or deletes it. */
  private async runningSpec(name: string, scope: ApplyScope): Promise<{ info: PcProcessConfig; command: string }> {
    let info: PcProcessConfig;
    try {
      info = await this.pc.processInfo(name);
    } catch (e) {
      throw new Error(
        `cannot read the running spec of ${name} (${getErrorMessage(e)}) — refusing an apply that would recreate it outside the ${describeApplyScope(scope)} scope`,
      );
    }
    const command = info.command;
    if (!command)
      throw new Error(
        `${name} reports no running command — refusing an apply that would recreate it outside the ${describeApplyScope(scope)} scope`,
      );
    return { info, command };
  }

  /** Re-declares a dropped process from the config the last apply submitted: the daemon reports
   *  readiness_probe/availability/shutdown normalized, so its own report cannot restore them. */
  private reviveDropped(
    name: string,
    info: PcProcessConfig,
    command: string,
    scope: ApplyScope,
  ): { spec: Record<string, unknown>; baseline: PinSource } {
    if (Object.keys(info.dependsOn ?? {}).length > 0)
      throw new Error(
        `${name} is running with depends_on the rendered config no longer declares — refusing an apply that would delete it outside the ${describeApplyScope(scope)} scope`,
      );
    const previous = this.lastAppliedSpec(name, info);
    if (!previous)
      throw new Error(
        `${name} is running but the rendered config no longer declares it, and ${overlayConfigPath()} holds no spec that still matches it — refusing an apply that would either delete it or revive it without its health gate, outside the ${describeApplyScope(scope)} scope`,
      );
    const spec: Record<string, unknown> = { ...previous.spec, command, environment: info.environment ?? [] };
    if (info.disabled === true) spec.disabled = true;
    else delete spec.disabled;
    // info.environment is the daemon's merged report, so it already holds the project block
    return { spec, baseline: { baseline: previous.spec, envIncludesProject: true } };
  }

  /** The spec the last overlay apply submitted for `name`, in rendered-yaml form. Null when that
   *  config is absent, silent about the process, or no longer describes what the daemon runs. */
  private lastAppliedSpec(name: string, info: PcProcessConfig): Baseline | null {
    return this.specFromConfig(overlayConfigPath(), name, info);
  }

  private specFromConfig(path: string, name: string, info: PcProcessConfig): Baseline | null {
    let doc: unknown;
    try {
      doc = loadYaml(readFileSync(path, 'utf8'));
    } catch (e) {
      this.log.debug(`no config to source ${name} from (${path}): ${getErrorMessage(e)}`);
      return null;
    }
    if (!isRecord(doc) || !isRecord(doc.processes)) return null;
    const spec = doc.processes[name];
    if (!isRecord(spec)) return null;
    const projectEnv = strList(doc.environment);
    const matches = specMatchesRunning(
      {
        command: typeof spec.command === 'string' ? spec.command : '',
        environment: [...projectEnv, ...strList(spec.environment)],
        dependsOn: isRecord(spec.depends_on) ? Object.keys(spec.depends_on) : [],
      },
      info,
    );
    if (!matches) this.log.warn(`${path} no longer describes the running ${name} — it cannot source its spec`);
    return matches ? { spec, projectEnv } : null;
  }

  /** Checks the config actually submitted against every field `project update` compares: the ones the
   *  daemon reports in rendered form against processInfo, the ones it rewrites against the baseline. */
  private async refuseSpecDrift(cfgPath: string, scope: ApplyScope, baselines: Map<string, PinSource>): Promise<void> {
    const doc = loadYaml(readFileSync(cfgPath, 'utf8'));
    if (!isRecord(doc) || !isRecord(doc.processes)) return;
    const processes = doc.processes;
    const projectEnv = strList(doc.environment);
    const drift: string[] = [];
    for (const proc of await this.pc.listAll()) {
      const spec = processes[proc.name];
      // a supervised process the render dropped is refuseSwapBeyondScope's case, not this one
      if (!isRecord(spec)) continue;
      const namespace = typeof spec.namespace === 'string' ? spec.namespace : '';
      if (inApplyScope(scope, proc.name, namespace)) continue;
      const info = await this.pc.processInfo(proc.name);
      const source = baselines.get(proc.name);
      const fields = runningFieldDrift(spec, source?.envIncludesProject ? [] : projectEnv, info);
      if (source) {
        fields.push(...specFieldDiff(rewrittenFields(spec), rewrittenFields(source.baseline)));
      }
      if (fields.length > 0)
        drift.push(
          `${proc.name} would be recreated outside the ${describeApplyScope(scope)} scope (${fields.join(', ')} differ)`,
        );
    }
    if (drift.length === 0) return;
    throw new Error(`overlay apply refused: ${drift.join('; ')}`);
  }

  /** Deliberately redundant with the pinning above: a regression there must be loud, not destructive.
   *  A supervised process missing from the submitted config offends exactly as a swapped one does. */
  private async refuseSwapBeyondScope(
    cfgPath: string,
    scope: ApplyScope,
    namespaces: Map<string, string>,
  ): Promise<void> {
    const submitted = submittedProcessNames(cfgPath);
    const dropped = (await this.pc.listAll()).map((p) => p.name).filter((name) => !submitted.has(name));
    const suspects = new Set([...(await swapDiffSet(this.pc, cfgPath)), ...dropped]);
    const offenders = [...suspects].filter((name) => !inApplyScope(scope, name, namespaces.get(name) ?? ''));
    if (offenders.length === 0) return;
    throw new Error(
      `overlay apply refused: it would recreate or delete ${offenders.join(', ')} outside the ${describeApplyScope(scope)} scope — run Redeploy instead`,
    );
  }

  async refreshFleetYamlResult(cfgPath?: string): Promise<FleetRestage> {
    let resolved = cfgPath;
    if (!resolved) {
      try {
        resolved = await this.buildRenderedConfig({ refreshEvalCache: true, timeoutMs: FORCED_RENDER_TIMEOUT_MS });
      } catch (e) {
        // execFile sets killed when it ends the build at its timeout
        if (isRecord(e) && e.killed === true) {
          return { error: `devenv build timed out after ${FORCED_RENDER_TIMEOUT_MS / 1000} s` };
        }
        return { error: `devenv build failed: ${getErrorMessage(e)}` };
      }
    }
    return this.stageFleetYamlResult(resolved);
  }

  async refreshFleetYaml(cfgPath?: string): Promise<string | null> {
    const result = await this.refreshFleetYamlResult(cfgPath);
    return 'path' in result ? result.path : null;
  }

  async renderDesiredFleetYaml(): Promise<string | null> {
    return this.stageFleetYaml(await this.renderedConfigPath().catch(() => undefined), {
      siblingName: 'fleet.desired.yaml',
    });
  }

  private stageFleetYaml(
    cfgPath: string | undefined,
    opts: { siblingName?: string | null; logSuccess?: boolean; failMessage?: string } = {},
  ): string | null {
    const result = this.stageFleetYamlResult(cfgPath, opts);
    return 'path' in result ? result.path : null;
  }

  private stageFleetYamlResult(
    cfgPath: string | undefined,
    opts: { siblingName?: string | null; logSuccess?: boolean; failMessage?: string } = {},
  ): FleetRestage {
    const { siblingName = null, logSuccess = false, failMessage = 'fleet yaml stage failed' } = opts;
    const fleet = cfgPath ? extractFleetPaths(cfgPath) : null;
    if (!fleet) return { error: `${cfgPath ?? 'the rendered config'} names no LOCAL_FLEET_SOURCE/LOCAL_FLEET_PATH` };
    const src = fleet.source;
    const dst = siblingName ? join(dirname(fleet.path), siblingName) : fleet.path;
    try {
      mkdirSync(dirname(dst), { recursive: true });
      const tmp = `${dst}.tmp`;
      // crash residue inherits the store's 0444 mode and would EACCES every retry's copy — clear it first
      rmSync(tmp, { force: true });
      copyFileSync(src, tmp);
      renameSync(tmp, dst);
      if (logSuccess) this.log.log(`fleet yaml refreshed (${src} → ${dst})`);
      return { path: dst };
    } catch (e) {
      // Callers pass the returned path to spawned local.fleet processes — don't return one that doesn't reflect the seed.
      this.log.warn(`${failMessage}: ${getErrorMessage(e)}`);
      return { error: `could not copy ${src} to ${dst}: ${getErrorMessage(e)}` };
    }
  }

  armRefreshEval(): void {
    this.forceRefreshEval = true;
  }

  invalidateRenderedConfig(): void {
    this.renderedConfigCache.invalidate();
  }
}
