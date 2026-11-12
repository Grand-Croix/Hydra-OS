import {
  type ContractChoice,
  type ContractDeclarations,
  type ContractDefinition,
  type ContractId,
  type ContractImplementationEntry,
  type ContractImplementations,
  getContractToken,
  type PluginContracts,
} from '@hydrahost/plugin-sdk';
import { type ContractBindingRow, type ContractBindingTable } from '@hydrahost/plugins-config';

export const HOST_CONTRACT_REGISTRY = Symbol.for('@hydrahost/plugin-host/HOST_CONTRACT_REGISTRY');

export interface ExpectedImplementation {
  contract: string;
  key: string | undefined;
  token: symbol;
}

type ReadMethod = 'get' | 'all' | 'choose';

function bindingKey(contract: string, key: string | undefined): string {
  return key === undefined ? contract : `${contract}#${key}`;
}

function isPresence(definition: ContractDefinition | undefined): boolean {
  return definition?.cardinality === 'one' && definition.presence === true;
}

// the injector hands back unknown; provideContract types each class as ContractImplementations[K] where the plugin lists it
function isImplementation<K extends ContractId>(value: unknown): value is ContractImplementations[K] {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

export function contractDefinitionMap(
  definitions: readonly ContractDefinition[],
): ReadonlyMap<string, ContractDefinition> {
  return new Map(definitions.map((definition) => [definition.id, definition]));
}

export function declaredContractIds(declarations: ContractDeclarations): ReadonlySet<string> {
  return new Set([
    ...(declarations.provides ?? []).map((entry) => (typeof entry === 'string' ? entry : entry.contract)),
    ...(declarations.requires ?? []),
    ...(declarations.optional ?? []),
  ]);
}

export function expectedImplementations(
  table: ContractBindingTable,
  definitions: ReadonlyMap<string, ContractDefinition>,
  pluginId: string,
): ExpectedImplementation[] {
  return table.rows
    .filter(
      (row) => row.runsOn === 'hub' && row.candidates.includes(pluginId) && !isPresence(definitions.get(row.contract)),
    )
    .map((row) => ({ contract: row.contract, key: row.key, token: getContractToken(row.contract, row.key) }));
}

class ScopedPluginContracts implements PluginContracts {
  constructor(
    private readonly registry: HostContractRegistry,
    private readonly pluginId: string,
    private readonly declared: ReadonlySet<string>,
  ) {}

  provider(id: ContractId, key?: string): string | undefined {
    this.assertDeclared(id);
    return this.registry.provider(id, key);
  }

  get<K extends ContractId>(id: K, key?: string): ContractImplementations[K] | undefined {
    this.assertDeclared(id);
    return this.registry.get(id, key);
  }

  all<K extends ContractId>(id: K): readonly ContractImplementationEntry<K>[] {
    this.assertDeclared(id);
    return this.registry.all(id);
  }

  choose<K extends ContractId>(id: K, stored: string | null): ContractChoice<K> {
    this.assertDeclared(id);
    return this.registry.choose(id, stored);
  }

  private assertDeclared(id: string): void {
    if (!this.declared.has(id)) {
      throw new Error(
        `plugin ${this.pluginId} read "${id}", which it does not list under provides, requires or optional`,
      );
    }
  }
}

export class HostContractRegistry {
  private readonly rows: ReadonlyMap<string, ContractBindingRow>;
  private readonly cardinalities: ReadonlyMap<string, ContractBindingRow['cardinality']>;
  private readonly attached = new Map<string, Map<string, unknown>>();

  constructor(
    table: ContractBindingTable,
    private readonly definitions: ReadonlyMap<string, ContractDefinition>,
  ) {
    this.rows = new Map(table.rows.map((row) => [bindingKey(row.contract, row.key), row]));
    this.cardinalities = new Map(table.rows.map((row) => [row.contract, row.cardinality]));
  }

  attach(pluginId: string, expected: readonly ExpectedImplementation[], instances: readonly unknown[]): void {
    expected.forEach(({ contract, key }, index) => {
      const instance = instances[index];
      if (instance === undefined) {
        const keyed = key === undefined ? '' : ` key ${key}`;
        const option = key === undefined ? '' : `, { key: '${key}' }`;
        throw new Error(
          `plugin ${pluginId} provides "${contract}"${keyed}, but its backend module has no provider for it. Add provideContract('${contract}', <Class>${option}) to its providers`,
        );
      }
      const byPlugin = this.attached.get(bindingKey(contract, key)) ?? new Map<string, unknown>();
      byPlugin.set(pluginId, instance);
      this.attached.set(bindingKey(contract, key), byPlugin);
    });
  }

  provider(id: ContractId, key?: string): string | undefined {
    const row = this.rows.get(bindingKey(id, key));
    if (row === undefined || row.cardinality === 'many') return undefined;
    return row.provider ?? undefined;
  }

  get<K extends ContractId>(id: K, key?: string): ContractImplementations[K] | undefined {
    const row = this.readable(id, key, 'get');
    if (row === undefined) return undefined;
    if (row.provider !== null) return this.implementation<K>(row, row.provider);
    if (row.reason === 'owner-fallback' || row.reason === 'no-candidate') return undefined;
    // an explicit or contested row that a process without the boot check reads must not serve the core default
    throw new Error(`"${id}" has no bound provider (${row.reason}): add a bind entry that names one`);
  }

  all<K extends ContractId>(id: K): readonly ContractImplementationEntry<K>[] {
    const row = this.readable(id, undefined, 'all');
    if (row === undefined) return [];
    return row.candidates.map((pluginId) => ({ pluginId, implementation: this.implementation<K>(row, pluginId) }));
  }

  choose<K extends ContractId>(id: K, stored: string | null): ContractChoice<K> {
    const row = this.readable(id, undefined, 'choose');
    const candidates = row?.candidates ?? [];
    if (stored !== null) {
      if (row === undefined || !candidates.includes(stored)) return { status: 'missing', pluginId: stored };
      return { status: 'chosen', pluginId: stored, implementation: this.implementation<K>(row, stored) };
    }
    const [only, ...others] = candidates;
    if (row === undefined || only === undefined) return { status: 'off' };
    if (others.length > 0) return { status: 'required', candidates };
    return { status: 'chosen', pluginId: only, implementation: this.implementation<K>(row, only) };
  }

  scopedFor(pluginId: string, declared: ReadonlySet<string>): PluginContracts {
    return new ScopedPluginContracts(this, pluginId, declared);
  }

  private readable(id: string, key: string | undefined, method: ReadMethod): ContractBindingRow | undefined {
    const cardinality = this.cardinalities.get(id);
    if (cardinality === undefined) return undefined;
    if (isPresence(this.definitions.get(id))) throw new Error(`"${id}" is a presence contract: use provider()`);
    const methods: readonly ReadMethod[] = cardinality === 'many' ? ['all', 'choose'] : ['get'];
    if (!methods.includes(method)) throw new Error(`"${id}" is a ${cardinality} contract: use ${methods[0]}`);
    return this.rows.get(bindingKey(id, key));
  }

  private implementation<K extends ContractId>(row: ContractBindingRow, pluginId: string): ContractImplementations[K] {
    const instance = this.attached.get(bindingKey(row.contract, row.key))?.get(pluginId);
    if (!isImplementation<K>(instance)) {
      throw new Error(
        `"${row.contract}" is bound to ${pluginId}, and its implementation is not attached. Read contracts at call time, not in a constructor or factory`,
      );
    }
    return instance;
  }
}
