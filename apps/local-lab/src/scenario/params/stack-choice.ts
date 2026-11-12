import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import type { BaselineLayerId, ParamsDoc, StackChoiceSourceId } from '../../contract';
import type { ParamProblem } from './params';
import { DiskLayoutsSource } from './sources/disk-layouts.source';
import { FleetNodesSource } from './sources/fleet-nodes.source';
import { LayersSource } from './sources/layers.source';
import { NetrisVersionsSource } from './sources/netris-versions.source';
import { OsCatalogSource } from './sources/os-catalog.source';
import { TopologyNodesSource } from './sources/topology-nodes.source';

export interface ChoiceItem {
  value: string | number;
  label: string;
}

export interface StackChoiceQuery {
  node?: number;
  /** The bundle's own document for the layer in `STACK_CHOICE_BASELINE`, so a source can list values before converge. */
  baseline?: unknown;
}

export interface StackChoiceSource {
  readonly id: StackChoiceSourceId;
  available(): boolean;
  list(query: StackChoiceQuery): Promise<ChoiceItem[]>;
}

export const STACK_CHOICE_SOURCES = Symbol('STACK_CHOICE_SOURCES');

export const STACK_CHOICE_BASELINE: Partial<Record<StackChoiceSourceId, BaselineLayerId>> = {
  'topology.nodes': 'topology',
};

// layers and disk-layouts carry structured values that the hub's provision validator checks at run time
const MEMBERSHIP_CHECKED: Readonly<Record<StackChoiceSourceId, boolean>> = Object.freeze({
  'fleet.nodes': true,
  'os.catalog': true,
  layers: false,
  'disk-layouts': false,
  'topology.nodes': true,
  'netris.versions': true,
});

const CHECK_LIST_TIMEOUT_MS = 10_000;

@Injectable()
export class StackChoiceService {
  constructor(@Inject(STACK_CHOICE_SOURCES) private readonly sources: readonly StackChoiceSource[]) {}

  private source(id: StackChoiceSourceId): StackChoiceSource | undefined {
    return this.sources.find((s) => s.id === id);
  }

  available(id: StackChoiceSourceId): boolean {
    return this.source(id)?.available() ?? false;
  }

  async list(id: StackChoiceSourceId, query: StackChoiceQuery): Promise<ChoiceItem[]> {
    const source = this.source(id);
    if (!source || !source.available()) throw new NotFoundException(`the stack-choice source '${id}' is not available`);
    return source.list(query);
  }

  async check(
    doc: ParamsDoc,
    values: Record<string, unknown>,
    baseline: Partial<Record<BaselineLayerId, unknown>> = {},
  ): Promise<{ problems: ParamProblem[]; unavailableSources: StackChoiceSourceId[] }> {
    const problems: ParamProblem[] = [];
    const unavailableSources: StackChoiceSourceId[] = [];
    for (const [name, prop] of Object.entries(doc.properties)) {
      const choice = prop['x-stackChoice'];
      const value = values[name];
      if (!choice || value === undefined || value === null || !MEMBERSHIP_CHECKED[choice.source]) continue;
      if (unavailableSources.includes(choice.source)) continue;
      const layer = STACK_CHOICE_BASELINE[choice.source];
      const query = layer !== undefined && baseline[layer] !== undefined ? { baseline: baseline[layer] } : {};
      const items = await this.listWithinBound(choice.source, query);
      if (items === undefined) {
        unavailableSources.push(choice.source);
        continue;
      }
      const allowed = new Set(items.map((item) => String(item.value)));
      const given: unknown[] = Array.isArray(value) ? value : [value];
      const missing = given.filter((v) => !allowed.has(String(v)));
      if (missing.length > 0)
        problems.push({ path: `/${name}`, message: `${missing.join(', ')} is not in ${choice.source}` });
    }
    return { problems, unavailableSources };
  }

  // list() takes no signal, so a source that times out keeps running; the check only stops waiting for it
  private listWithinBound(id: StackChoiceSourceId, query: StackChoiceQuery): Promise<ChoiceItem[] | undefined> {
    const signal = AbortSignal.timeout(CHECK_LIST_TIMEOUT_MS);
    const timedOut = new Promise<undefined>((resolve) =>
      signal.addEventListener('abort', () => resolve(undefined), { once: true }),
    );
    return Promise.race([this.list(id, query), timedOut]);
  }
}

export const STACK_CHOICE_SOURCE_CLASSES = [
  FleetNodesSource,
  OsCatalogSource,
  LayersSource,
  DiskLayoutsSource,
  TopologyNodesSource,
  NetrisVersionsSource,
] as const;
