import type { ContractCardinality } from '@hydrahost/plugin-sdk';
import { RECOMMENDED_PRESET } from './edition-env.js';

import { type BindSetting, CONTRACT_ID, CONTRACT_KEY, type PreferSetting } from './hydraos-config.js';
import { overlayKey } from './overlay.js';

const CORE_OWNER = 'hydraos';

export type BindingReason =
  | 'bind'
  | 'prefer'
  | 'only-candidate'
  | 'owner-fallback'
  | 'no-candidate'
  | 'every-candidate'
  | 'contest'
  // an explicit contract with candidates and no bind; provider is null
  | 'explicit-unbound';

export interface ContractBindingRow {
  contract: string;
  cardinality: ContractCardinality;
  runsOn: 'hub' | 'web';
  // one-per-key only
  key?: string;
  provider: string | null;
  candidates: readonly string[];
  reason: BindingReason;
  // only when reason is bind or prefer
  layer?: string;
  // only when reason is owner-fallback
  fallback?: string;
  definedBy: string;
  slots: readonly string[];
}

export interface ContractProblem {
  level: 'fail' | 'warn' | 'info';
  code: string;
  message: string;
}

export interface ContractBindingTable {
  rows: readonly ContractBindingRow[];
  problems: readonly ContractProblem[];
  configFile: { path: string; format: 'json' | 'ts' } | undefined;
}

export interface ContractDefinitionInput {
  id: string;
  cardinality: ContractCardinality;
  runsOn: 'hub' | 'web';
  fallback?: string;
  slots?: readonly string[];
  presence?: boolean;
  keys?: readonly string[];
  selection?: 'auto' | 'explicit';
}

export type ProvidedContractInput = string | { contract: string; key: string };

export interface ContractDeclarationInput {
  defines?: readonly ContractDefinitionInput[];
  provides?: readonly ProvidedContractInput[];
  requires?: readonly string[];
  optional?: readonly string[];
}

export interface ContractPlugin {
  id: string;
  packageName: string;
  enabled: boolean;
  // why the plugin is off, in the words of a bind problem; read only when enabled is false
  off: string;
  hasBackendModule: boolean;
  hasFrontend: boolean;
  // undefined for a stub and for a package with no backend manifest
  declarations: ContractDeclarationInput | undefined;
}

export interface ContractSettings {
  bind: readonly BindSetting[];
  prefer: readonly PreferSetting[];
  file: string | undefined;
}

export interface ContractBindingLogger {
  log(message: string): void;
  warn(message: string): void;
}

export class ContractBindingError extends Error {
  readonly problems: readonly ContractProblem[];

  constructor(problems: readonly ContractProblem[]) {
    super(formatProblems('contract bindings failed', problems));
    this.name = 'ContractBindingError';
    this.problems = problems;
  }
}

interface Definition {
  definition: ContractDefinitionInput;
  definedBy: string;
}

interface Provision {
  pluginId: string;
  contract: string;
  key: string | undefined;
}

interface Context {
  plugins: readonly ContractPlugin[];
  provisions: readonly Provision[];
  binds: ReadonlyMap<string, BindSetting>;
  prefers: ReadonlyMap<string, PreferSetting>;
  settings: ContractSettings;
  problems: ContractProblem[];
}

type RowBase = Omit<ContractBindingRow, 'provider' | 'reason' | 'layer' | 'fallback'>;

const ONE_ONLY_FIELDS: readonly ('slots' | 'fallback' | 'presence' | 'selection')[] = [
  'slots',
  'fallback',
  'presence',
  'selection',
];

// declaration problems throw at build and at boot; binding problems wait for assertContractBindings at boot.
export function resolveContractBindings(input: {
  core: readonly ContractDefinitionInput[];
  plugins: readonly ContractPlugin[];
  settings: ContractSettings;
}): ContractBindingTable {
  const plugins = [...input.plugins].sort((a, b) => compareIds(a.id, b.id));
  const active = plugins.filter((plugin) => plugin.enabled && plugin.declarations !== undefined);
  const definitions = definitionsOf(input.core, active);
  const failures = [
    ...plugins.flatMap(declarationProblems),
    ...active.flatMap((plugin) => provisionProblems(plugin, definitions)),
    ...slotProblems(definitions),
  ];
  if (failures.length > 0) throw new ContractBindingError(failures);

  const provisions = active.flatMap(provisionsOf);
  const problems: ContractProblem[] = [];
  const binds = bindsOf(input.settings.bind, definitions, provisions, plugins, problems);
  const prefers = prefersOf(input.settings.prefer, definitions, problems);
  problems.push(...inertProvisions(provisions, definitions));
  const context: Context = { plugins, provisions, binds, prefers, settings: input.settings, problems };
  const rows = [...definitions.values()]
    .sort((a, b) => compareIds(a.definition.id, b.definition.id))
    .flatMap((entry) => rowsOf(entry, context));
  problems.push(...groupedSlotNotices(rows), ...requirementProblems(active, definitions, rows));
  return { rows, problems, configFile: configFileOf(input.settings.file) };
}

export function assertContractBindings(table: ContractBindingTable, logger: ContractBindingLogger): void {
  const failures = table.problems.filter((problem) => problem.level === 'fail');
  if (failures.length > 0) throw new ContractBindingError(failures);
  for (const row of table.rows) logger.log(bindingLine(row));
  for (const problem of table.problems) {
    if (problem.level === 'warn') logger.warn(problem.message);
    else logger.log(problem.message);
  }
}

// the hub boot smoke reads this layout, so the header stays `<header> (<n> problems):`
export function formatProblems(header: string, problems: readonly ContractProblem[]): string {
  const count = `${problems.length} problem${problems.length === 1 ? '' : 's'}`;
  return [`${header} (${count}):`, ...problems.map((problem) => bullet(problem.message))].join('\n');
}

function bullet(message: string): string {
  const [first = '', ...rest] = message.split('\n');
  return [`  • ${first}`, ...rest.map((line) => `    ${line}`)].join('\n');
}

// the hub boot smoke reads this format, so it does not change
function bindingLine(row: ContractBindingRow): string {
  const name = row.key === undefined ? row.contract : `${row.contract} ${row.key}`;
  return `contract ${name}: ${bindingState(row)}`;
}

function bindingState(row: ContractBindingRow): string {
  switch (row.reason) {
    case 'owner-fallback':
      return `${row.fallback ?? ''} (owner fallback)`;
    case 'no-candidate':
      return 'off (no candidate)';
    case 'every-candidate':
      return `${row.candidates.join(', ')} (every candidate)`;
    case 'contest':
    case 'explicit-unbound':
      return `off (${row.reason})`;
    default:
      return `${row.provider ?? 'off'} (${row.reason}${row.layer === undefined ? '' : `, ${row.layer}`})`;
  }
}

function definitionsOf(
  core: readonly ContractDefinitionInput[],
  active: readonly ContractPlugin[],
): Map<string, Definition> {
  const definitions = new Map<string, Definition>();
  for (const definition of core) definitions.set(definition.id, { definition, definedBy: CORE_OWNER });
  for (const plugin of active) {
    for (const definition of plugin.declarations?.defines ?? []) {
      if (!definitions.has(definition.id)) definitions.set(definition.id, { definition, definedBy: plugin.id });
    }
  }
  return definitions;
}

function declarationProblems(plugin: ContractPlugin): ContractProblem[] {
  const declarations = plugin.declarations;
  if (declarations === undefined) return [];
  const p = plugin.id;
  const problems: ContractProblem[] = [];
  const defined = new Set<string>();
  for (const definition of declarations.defines ?? []) {
    const id = definition.id;
    if (!CONTRACT_ID.test(id)) {
      problems.push(
        fail(
          'A1',
          `plugin ${p} defines "${id}": a contract id is <owner>/<name>/v<major>, for example ${p}/power-source/v1`,
        ),
      );
    } else if (!id.startsWith(`${p}/`)) {
      problems.push(
        fail('A2', `plugin ${p} defines "${id}": a plugin defines contracts only under "${p}/". Core owns "hydraos/"`),
      );
    }
    if (defined.has(id)) problems.push(fail('A3', `plugin ${p} defines "${id}" twice`));
    defined.add(id);
    problems.push(...fieldProblems(p, definition));
  }
  const requires = declarations.requires ?? [];
  const optional = declarations.optional ?? [];
  const lists: readonly [string, readonly string[]][] = [
    ['requires', requires],
    ['optional', optional],
  ];
  for (const [list, ids] of lists) {
    for (const id of ids.filter((entry) => !CONTRACT_ID.test(entry))) {
      problems.push(
        fail(
          'A5',
          `plugin ${p} lists "${id}" under ${list}: requires and optional take contract ids only, such as hydraos/crm/v1`,
        ),
      );
    }
  }
  for (const id of requires.filter((entry) => optional.includes(entry))) {
    problems.push(fail('A6', `plugin ${p} lists "${id}" under both requires and optional`));
  }
  const provided = new Set<string>();
  for (const entry of declarations.provides ?? []) {
    const { contract, key } = provision(entry);
    const name = rowKey(contract, key);
    if (provided.has(name)) {
      problems.push(
        fail('A7', `plugin ${p} provides "${contract}"${key === undefined ? '' : ` for key ${key}`} twice`),
      );
    }
    provided.add(name);
  }
  return problems;
}

function fieldProblems(p: string, definition: ContractDefinitionInput): ContractProblem[] {
  const id = definition.id;
  const wrong = (field: string, cardinality: string): ContractProblem =>
    fail('A4', `plugin ${p} defines "${id}" with ${field}, which only a ${cardinality} contract takes`);
  const problems: ContractProblem[] = [];
  if (definition.cardinality !== 'one') {
    for (const field of ONE_ONLY_FIELDS.filter((name) => definition[name] !== undefined))
      problems.push(wrong(field, 'one'));
  }
  if (definition.cardinality !== 'one-per-key' && definition.keys !== undefined)
    problems.push(wrong('keys', 'one-per-key'));
  const presenceClash =
    definition.fallback !== undefined || definition.slots !== undefined || definition.runsOn === 'web';
  if (definition.cardinality === 'one' && definition.presence === true && presenceClash) {
    problems.push(
      fail(
        'A4',
        `plugin ${p} defines "${id}" with presence, which only a one contract that runs on the hub, with no fallback and no slots, takes`,
      ),
    );
  }
  return problems;
}

function provisionProblems(plugin: ContractPlugin, definitions: ReadonlyMap<string, Definition>): ContractProblem[] {
  const p = plugin.id;
  return (plugin.declarations?.provides ?? []).flatMap((entry) => {
    const { contract, key } = provision(entry);
    const definition = definitions.get(contract)?.definition;
    if (definition === undefined) return [];
    const keyProblem = keyProblemOf(p, definition, key);
    if (keyProblem !== undefined) return [fail('A10', keyProblem)];
    if (definition.runsOn === 'hub' && definition.presence !== true && !plugin.hasBackendModule) {
      return [
        fail('A8', `plugin ${p} provides "${contract}", which runs on the hub, but has no backendModule to supply it`),
      ];
    }
    if (definition.runsOn === 'web' && !plugin.hasFrontend) {
      return [fail('A9', `plugin ${p} provides "${contract}", which runs on the web, but the package has no frontend`)];
    }
    return [];
  });
}

function keyProblemOf(p: string, definition: ContractDefinitionInput, key: string | undefined): string | undefined {
  const id = definition.id;
  if (definition.cardinality !== 'one-per-key') {
    return key === undefined
      ? undefined
      : `plugin ${p} provides "${id}" for key ${key}: it takes no key. Write '${id}'`;
  }
  const keys = definition.keys ?? [];
  if (key === undefined) {
    const listed = keys.length > 0 ? keys.join(', ') : 'any key';
    return `plugin ${p} provides "${id}" with no key: it takes one provider per key (${listed}). Write { contract: '${id}', key: '${keys[0] ?? 'KEY'}' }`;
  }
  if (!CONTRACT_KEY.test(key)) {
    return `plugin ${p} provides "${id}" for key ${key}: a key matches ${CONTRACT_KEY.source}, such as INFINIBAND`;
  }
  if (definition.keys !== undefined && !keys.includes(key)) {
    return `plugin ${p} provides "${id}" for key ${key}: its keys are ${keys.join(', ')}`;
  }
  return undefined;
}

function slotProblems(definitions: ReadonlyMap<string, Definition>): ContractProblem[] {
  const owners = new Map<string, string>();
  const problems: ContractProblem[] = [];
  for (const { definition } of definitions.values()) {
    for (const slot of definition.slots ?? []) {
      const owner = owners.get(slot);
      if (owner === undefined) owners.set(slot, definition.id);
      else problems.push(fail('A11', `slot ${slot} is grouped by both "${owner}" and "${definition.id}"`));
    }
  }
  return problems;
}

function provision(entry: ProvidedContractInput): { contract: string; key: string | undefined } {
  return typeof entry === 'string' ? { contract: entry, key: undefined } : { contract: entry.contract, key: entry.key };
}

function provisionsOf(plugin: ContractPlugin): Provision[] {
  return (plugin.declarations?.provides ?? []).map((entry) => ({ pluginId: plugin.id, ...provision(entry) }));
}

function inertProvisions(
  provisions: readonly Provision[],
  definitions: ReadonlyMap<string, Definition>,
): ContractProblem[] {
  const seen = new Set<string>();
  return provisions.flatMap((entry) => {
    if (definitions.has(entry.contract) || !firstTime(seen, `${entry.pluginId} ${entry.contract}`)) return [];
    return [
      info(
        'I4',
        `plugin ${entry.pluginId} provides "${entry.contract}", and no enabled plugin or core contract defines it. The provision is inert`,
      ),
    ];
  });
}

function bindsOf(
  settings: readonly BindSetting[],
  definitions: ReadonlyMap<string, Definition>,
  provisions: readonly Provision[],
  plugins: readonly ContractPlugin[],
  problems: ContractProblem[],
): Map<string, BindSetting> {
  const binds = new Map<string, BindSetting>();
  const reported = new Set<string>();
  for (const setting of settings) {
    const id = setting.contract;
    const at = `bind in ${setting.layer}`;
    const definition = definitions.get(id)?.definition;
    if (definition === undefined) {
      if (firstTime(reported, id))
        problems.push(fail('B1', `${at} names "${id}", and no enabled plugin or core contract defines it`));
      continue;
    }
    if (definition.cardinality === 'many') {
      if (firstTime(reported, id)) {
        problems.push(
          fail(
            'B4',
            `${at} names "${id}", which keeps every candidate active. Each record picks its provider. Disable a plugin to remove it`,
          ),
        );
      }
      continue;
    }
    if (definition.cardinality === 'one-per-key') {
      if (setting.key === undefined) {
        problems.push(keyedBindWithoutKey(at, setting.plugin, definition, provisions, plugins));
        continue;
      }
      if (definition.keys !== undefined && !definition.keys.includes(setting.key)) {
        problems.push(
          fail('B7', `${at} names key ${setting.key} for "${id}". Its keys are ${definition.keys.join(', ')}`),
        );
        continue;
      }
    } else if (setting.key !== undefined) {
      if (firstTime(reported, id)) {
        const keys = settings
          .filter((entry) => entry.contract === id && entry.key !== undefined)
          .map((entry) => entry.key);
        problems.push(
          fail(
            'B3',
            `${at} sets "${id}" per key (${keys.join(', ')}), but it takes one provider. Write "bind": { "${id}": "${setting.plugin}" }`,
          ),
        );
      }
      continue;
    }
    binds.set(rowKey(id, setting.key), setting);
  }
  return binds;
}

function keyedBindWithoutKey(
  at: string,
  plugin: string,
  definition: ContractDefinitionInput,
  provisions: readonly Provision[],
  plugins: readonly ContractPlugin[],
): ContractProblem {
  const id = definition.id;
  const keys = rowKeys(definition, provisions, []);
  const takes = `one provider per key: ${keys.length > 0 ? keys.join(', ') : 'no key yet'}`;
  const own = provisions.find((entry) => entry.pluginId === plugin && entry.contract === id);
  const example = own ?? provisions.find((entry) => entry.contract === id);
  const key = example?.key ?? keys[0] ?? 'KEY';
  const provider = example?.pluginId ?? '<plugin id>';
  const head =
    own === undefined
      ? `${at} sets "${id}" to ${plugin}, which is not a candidate: ${whyNot(plugin, id, plugins)}. It takes ${takes}.`
      : `${at} sets "${id}" to a plugin id, but it takes ${takes}.`;
  return fail('B3', `${head} Write "bind": { "${id}": { "${key}": "${provider}" } }`);
}

function prefersOf(
  settings: readonly PreferSetting[],
  definitions: ReadonlyMap<string, Definition>,
  problems: ContractProblem[],
): Map<string, PreferSetting> {
  const prefers = new Map<string, PreferSetting>();
  for (const setting of settings) {
    const definition = definitions.get(setting.contract)?.definition;
    const at = `prefer in ${setting.layer} names "${setting.contract}"`;
    if (definition === undefined) {
      problems.push(info('I3', `${at}, and no enabled plugin or core contract defines it. Ignored`));
    } else if (definition.cardinality !== 'one') {
      const takes = definition.cardinality === 'many' ? 'every candidate' : 'one provider per key';
      problems.push(fail('B6', `${at}, which takes ${takes}. Use bind`));
    } else if (definition.selection !== 'explicit') {
      prefers.set(setting.contract, setting);
    }
  }
  return prefers;
}

function rowsOf({ definition, definedBy }: Definition, context: Context): ContractBindingRow[] {
  if (definition.cardinality === 'many') return [manyRow(definition, definedBy, context)];
  if (definition.cardinality === 'one') return [singleRow(definition, definedBy, undefined, context)];
  const bound = [...context.binds.values()].flatMap((entry) =>
    entry.contract === definition.id && entry.key !== undefined ? [entry.key] : [],
  );
  return rowKeys(definition, context.provisions, bound).map((key) => singleRow(definition, definedBy, key, context));
}

function manyRow(definition: ContractDefinitionInput, definedBy: string, context: Context): ContractBindingRow {
  const candidates = candidatesOf(definition.id, undefined, context.provisions);
  if (candidates.length > 1) {
    context.problems.push(
      warn(
        'W1',
        `"${definition.id}" has ${candidates.length} candidates (${candidates.join(', ')}). Each record picks one. A record with no choice fails the operation`,
      ),
    );
  }
  return {
    ...rowBase(definition, definedBy, undefined, candidates),
    provider: null,
    reason: candidates.length === 0 ? 'no-candidate' : 'every-candidate',
  };
}

function singleRow(
  definition: ContractDefinitionInput,
  definedBy: string,
  key: string | undefined,
  context: Context,
): ContractBindingRow {
  const candidates = candidatesOf(definition.id, key, context.provisions);
  const base = rowBase(definition, definedBy, key, candidates);
  const bound = context.binds.get(rowKey(definition.id, key));
  if (bound !== undefined) {
    if (candidates.includes(bound.plugin))
      return { ...base, provider: bound.plugin, reason: 'bind', layer: bound.layer };
    context.problems.push(notCandidate(bound, definition.id, key, candidates, context.plugins));
  }
  if (candidates.length === 0) return fallbackRow(base, definition);
  if (definition.selection === 'explicit') {
    if (bound === undefined) context.problems.push(explicitUnbound(definition.id, candidates, context.settings));
    return { ...base, provider: null, reason: 'explicit-unbound' };
  }
  const [only] = candidates;
  if (candidates.length === 1 && only !== undefined) return { ...base, provider: only, reason: 'only-candidate' };
  const prefer = key === undefined ? context.prefers.get(definition.id) : undefined;
  if (prefer !== undefined) {
    for (const plugin of prefer.plugins) {
      if (candidates.includes(plugin)) return { ...base, provider: plugin, reason: 'prefer', layer: prefer.layer };
      context.problems.push(
        info(
          'I2',
          `prefer in ${prefer.layer} for "${definition.id}" skips ${plugin}: ${whyNot(plugin, definition.id, context.plugins)}`,
        ),
      );
    }
  }
  if (bound === undefined) context.problems.push(contest(definition.id, key, candidates, context.settings));
  return { ...base, provider: null, reason: 'contest' };
}

function rowBase(
  definition: ContractDefinitionInput,
  definedBy: string,
  key: string | undefined,
  candidates: readonly string[],
): RowBase {
  return {
    contract: definition.id,
    cardinality: definition.cardinality,
    runsOn: definition.runsOn,
    ...(key === undefined ? {} : { key }),
    candidates,
    definedBy,
    slots: definition.cardinality === 'one' ? [...(definition.slots ?? [])] : [],
  };
}

function fallbackRow(base: RowBase, definition: ContractDefinitionInput): ContractBindingRow {
  return definition.fallback === undefined
    ? { ...base, provider: null, reason: 'no-candidate' }
    : { ...base, provider: null, reason: 'owner-fallback', fallback: definition.fallback };
}

function rowKeys(
  definition: ContractDefinitionInput,
  provisions: readonly Provision[],
  bound: readonly string[],
): readonly string[] {
  if (definition.keys !== undefined) return definition.keys;
  const provided = provisions.flatMap((entry) =>
    entry.contract === definition.id && entry.key !== undefined ? [entry.key] : [],
  );
  return [...new Set([...provided, ...bound])].sort(compareIds);
}

function candidatesOf(contract: string, key: string | undefined, provisions: readonly Provision[]): string[] {
  const ids = provisions
    .filter((entry) => entry.contract === contract && entry.key === key)
    .map((entry) => entry.pluginId);
  return [...new Set(ids)].sort(compareIds);
}

function whyNot(name: string, contract: string, plugins: readonly ContractPlugin[]): string {
  const plugin = plugins.find((entry) => entry.id === name);
  if (plugin === undefined) return 'no installed plugin has that id';
  return plugin.enabled ? `it does not provide ${contract}` : plugin.off;
}

function notCandidate(
  bound: BindSetting,
  contract: string,
  key: string | undefined,
  candidates: readonly string[],
  plugins: readonly ContractPlugin[],
): ContractProblem {
  const subject = key === undefined ? `"${contract}"` : `"${contract}" key ${key}`;
  const listed = candidates.length > 0 ? candidates.join(', ') : 'none';
  const byPackage = plugins.some((entry) => entry.id === bound.plugin)
    ? undefined
    : plugins.find((entry) => entry.packageName === bound.plugin);
  return fail(
    'B2',
    [
      `bind in ${bound.layer} sets ${subject} to ${bound.plugin}, which is not a candidate: ${whyNot(bound.plugin, contract, plugins)}. Candidates: ${listed}`,
      ...(byPackage === undefined
        ? []
        : [`bind takes plugin ids: the id of ${byPackage.packageName} is ${byPackage.id}`]),
      ...(bound.basePreset ? [`Or set HYDRAOS_BASE_PRESET=${RECOMMENDED_PRESET} to replace that preset`] : []),
    ].join('\n'),
  );
}

function contest(
  contract: string,
  key: string | undefined,
  candidates: readonly string[],
  settings: ContractSettings,
): ContractProblem {
  const [first = '', ...others] = candidates;
  const subject = key === undefined ? contract : `${contract} for key ${key}`;
  return fail(
    'B5',
    [
      `${subject} takes one provider, and ${candidates.length} enabled plugins provide it: ${candidates.join(', ')}.`,
      'No bind entry and no prefer list picks one.',
      ...fixLines(contract, key, first, settings),
      `Or disable all but one: ${others.map(disableVariable).join(' ')}`,
    ].join('\n'),
  );
}

function explicitUnbound(contract: string, candidates: readonly string[], settings: ContractSettings): ContractProblem {
  const [first = ''] = candidates;
  const one = candidates.length === 1;
  return fail(
    'B8',
    [
      `${contract} takes an explicit bind, and ${candidates.length} enabled ${one ? 'plugin provides' : 'plugins provide'} it: ${candidates.join(', ')}.`,
      'Only a bind entry picks its provider. A base preset can bind it: check HYDRAOS_BASE_PRESET.',
      ...fixLines(contract, undefined, first, settings),
      `${one ? 'Or disable it' : 'Or disable every candidate'}: ${candidates.map(disableVariable).join(' ')}`,
    ].join('\n'),
  );
}

// the example names a candidate and never a setting value; the overlay cannot bind, so the env fix is _ENABLED=false
function fixLines(contract: string, key: string | undefined, plugin: string, settings: ContractSettings): string[] {
  const json = key === undefined ? `"${contract}": "${plugin}"` : `"${contract}": { "${key}": "${plugin}" }`;
  const file = settings.file;
  if (file === undefined) {
    return ['Fix: create hydraos.config.json, point HYDRAOS_CONFIG at it, and add:', `  { "bind": { ${json} } }`];
  }
  const typescript = !file.endsWith('.json');
  const ts = key === undefined ? `'${contract}': '${plugin}'` : `'${contract}': { ${key}: '${plugin}' }`;
  if (settings.bind.some((entry) => entry.layer === file)) {
    return [`Fix: add this entry to "bind" in ${file}:`, `  ${typescript ? `${ts},` : json}`];
  }
  return [`Fix: add this to ${file}:`, `  ${typescript ? `bind: { ${ts} },` : `"bind": { ${json} }`}`];
}

function groupedSlotNotices(rows: readonly ContractBindingRow[]): ContractProblem[] {
  return rows.flatMap((row) => {
    const holder = row.provider;
    if (row.slots.length === 0 || holder === null) return [];
    return row.candidates
      .filter((candidate) => candidate !== holder)
      .map((candidate) =>
        info(
          'I5',
          `${candidate} provides "${row.contract}". ${holder} holds the binding (${row.reason}). The grouped slots ${row.slots.join(', ')} of ${candidate} are off`,
        ),
      );
  });
}

function requirementProblems(
  active: readonly ContractPlugin[],
  definitions: ReadonlyMap<string, Definition>,
  rows: readonly ContractBindingRow[],
): ContractProblem[] {
  return active.flatMap((plugin) =>
    (plugin.declarations?.requires ?? []).flatMap((id) => {
      const why = unmetBecause(id, definitions, rows);
      if (why === undefined) return [];
      return [
        fail(
          'R1',
          `plugin ${plugin.id} requires "${id}", and no provider is bound and no owner fallback runs (${why}). ` +
            `Enable a provider, or disable ${plugin.id}: ${disableVariable(plugin.id)}`,
        ),
      ];
    }),
  );
}

// a contest or an unbound explicit contract already fails boot, so it adds no R1
function unmetBecause(
  id: string,
  definitions: ReadonlyMap<string, Definition>,
  rows: readonly ContractBindingRow[],
): string | undefined {
  const definition = definitions.get(id)?.definition;
  if (definition === undefined) return 'no enabled plugin defines it';
  if (definition.fallback !== undefined) return undefined;
  const own = rows.filter((row) => row.contract === id);
  const settled = own.some(
    (row) => row.provider !== null || row.reason === 'contest' || row.reason === 'explicit-unbound',
  );
  if (settled) return undefined;
  if (definition.cardinality === 'many' && own.some((row) => row.candidates.length > 0)) return undefined;
  return 'no candidate';
}

function configFileOf(file: string | undefined): ContractBindingTable['configFile'] {
  return file === undefined ? undefined : { path: file, format: file.endsWith('.json') ? 'json' : 'ts' };
}

function disableVariable(id: string): string {
  return `HYDRAOS_PLUGIN_${overlayKey(id)}_ENABLED=false`;
}

function rowKey(contract: string, key: string | undefined): string {
  return `${contract}#${key ?? ''}`;
}

function firstTime(seen: Set<string>, value: string): boolean {
  if (seen.has(value)) return false;
  seen.add(value);
  return true;
}

function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function fail(code: string, message: string): ContractProblem {
  return { level: 'fail', code, message };
}

export function warn(code: string, message: string): ContractProblem {
  return { level: 'warn', code, message };
}

export function info(code: string, message: string): ContractProblem {
  return { level: 'info', code, message };
}
