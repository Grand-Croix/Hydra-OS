import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  type ApplyPlan,
  type FleetNode,
  FleetNodeSchema,
  type LayerChange,
  type LayerDiff,
  type PreflightItem,
  SCENARIO_API_VERSION,
} from '../../contract';
import { FleetTopologyService } from '../../fleet/fleet-topology.service';
import { parseVersioned } from '../bundle/bundle-codec';
import type { BaselineLayer, LayerApplyContext, LayerCapture, LayerRequirement } from './baseline-layer';

const PortableFieldsSchema = FleetNodeSchema.pick({
  zone: true,
  cpus: true,
  memory_mb: true,
  disk_gb: true,
  arch: true,
  disks: true,
  data_mtu: true,
  network_type: true,
});
const PortableNodeSchema = PortableFieldsSchema.extend({ index: z.number().int().min(0) }).strict();
type PortableNode = z.infer<typeof PortableNodeSchema>;
const FIELDS = PortableFieldsSchema.keyof().options;
const PORTABLE: ReadonlySet<string> = new Set(FIELDS);
const HOST_FIELDS = FleetNodeSchema.keyof().options.filter((f) => !PORTABLE.has(f));

export const FleetDocSchema = z
  .object({ apiVersion: z.literal(SCENARIO_API_VERSION), kind: z.literal('Fleet'), nodes: z.array(PortableNodeSchema) })
  .strict();
export type FleetDoc = z.infer<typeof FleetDocSchema>;

export const parseFleetDoc = (doc: unknown): FleetDoc => parseVersioned(FleetDocSchema, doc, 'Fleet');

export interface FleetPort {
  read(): Promise<FleetNode[]>;
  /** `owner` is the scenario run writing, so the stack lease it holds admits the write. */
  write(nodes: FleetNode[], owner: string): Promise<void>;
  /** How the fleet's own apply planner classifies a change to `nodes`, disk wipes included. */
  preview(nodes: FleetNode[]): Promise<ApplyPlan>;
}

@Injectable()
export class TopologyFleetPort implements FleetPort {
  constructor(
    @Inject(FleetTopologyService)
    private readonly fleet: Pick<FleetTopologyService, 'getConfig' | 'putConfig' | 'previewPlan'>,
  ) {}

  async preview(nodes: FleetNode[]): Promise<ApplyPlan> {
    return this.fleet.previewPlan({ nodes });
  }

  async read(): Promise<FleetNode[]> {
    return (await this.fleet.getConfig()).nodes.map((n) => FleetNodeSchema.parse(n));
  }

  // empty BMC defaults and null per-node creds keep the stored bare-metal credentials
  async write(nodes: FleetNode[], owner: string): Promise<void> {
    const current = await this.fleet.getConfig();
    const rejected = await this.fleet.putConfig(
      {
        nodes,
        baremetal: {
          nics: current.baremetal.nics,
          arch: current.baremetal.arch,
          bmcDefaults: { username: '', password: '' },
          nodes: current.baremetal.nodes.map((n) => ({ ...n, bmc_user: null, bmc_pass: null })),
        },
      },
      owner,
    );
    if (rejected.length > 0)
      throw new Error(`the fleet refused ${rejected.map((r) => `${r.path} (${r.reason})`).join(', ')}`);
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const portable = (n: FleetNode, index: number): PortableNode => ({ index, ...PortableFieldsSchema.parse(n) });
const nodesNeeded = (doc: FleetDoc) => Math.max(...doc.nodes.map((n) => n.index + 1), 0);

/** The stack's nodes with the bundle's portable fields patched in by index; identity fields stay this stack's. */
function merge(current: FleetNode[], doc: FleetDoc): FleetNode[] {
  return current.map((have, index) => {
    const want = doc.nodes.find((n) => n.index === index);
    if (!want) return have;
    const { index: _index, ...fields } = want;
    return { ...have, ...fields };
  });
}

@Injectable()
export class FleetLayer implements BaselineLayer {
  readonly id = 'fleet';

  constructor(@Inject(TopologyFleetPort) private readonly port: FleetPort) {}

  requires(): LayerRequirement {
    return { ok: true };
  }

  async capture(): Promise<LayerCapture> {
    const nodes = (await this.port.read()).map(portable);
    return {
      available: true,
      reason: null,
      doc: { apiVersion: SCENARIO_API_VERSION, kind: 'Fleet', nodes },
      excluded: [{ path: `nodes[].{${HOST_FIELDS.join(',')}}`, reason: 'slot- or host-specific' }],
    };
  }

  private diffs(doc: FleetDoc, current: FleetNode[]): LayerDiff[] {
    return doc.nodes.flatMap((want): LayerDiff[] => {
      const have = current[want.index];
      if (!have)
        return [
          {
            layer: 'fleet',
            kind: 'missing',
            key: `node ${want.index}`,
            field: null,
            expected: want,
            actual: null,
          },
        ];
      return FIELDS.flatMap((f) =>
        same(have[f], want[f])
          ? []
          : [
              {
                layer: 'fleet',
                kind: 'field-diff',
                key: `node ${want.index}`,
                field: f,
                expected: want[f],
                actual: have[f],
              },
            ],
      );
    });
  }

  async checks(desired: unknown): Promise<PreflightItem[]> {
    const needed = nodesNeeded(parseFleetDoc(desired));
    const have = (await this.port.read()).length;
    if (needed <= have) return [];
    return [
      {
        id: 'fleet:node-count',
        label: 'fleet node count',
        status: 'fail',
        detail: `the bundle needs ${needed} fleet node(s) and this stack has ${have}`,
        fix: { kind: 'text', text: `set stack.fleetNodeCount to ${needed}` },
      },
    ];
  }

  async plan(desired: unknown): Promise<LayerChange | null> {
    const doc = parseFleetDoc(desired);
    const current = await this.port.read();
    const diffs = this.diffs(doc, current);
    if (diffs.length === 0) return null;
    const preview = await this.port.preview(merge(current, doc));
    return {
      layer: 'fleet',
      summary: `${diffs.length} fleet field(s)`,
      details: [
        ...diffs.map((d) => `${d.key} ${d.field ?? ''}: ${JSON.stringify(d.actual)} → ${JSON.stringify(d.expected)}`),
        ...(preview.reason === null ? [] : [preview.reason]),
      ],
      dataLoss: preview.dataLoss || preview.fallbackFullRebuild,
      hostExec: false,
    };
  }

  async apply(desired: unknown, ctx: LayerApplyContext): Promise<void> {
    const doc = parseFleetDoc(desired);
    const current = await this.port.read();
    const needed = nodesNeeded(doc);
    if (needed > current.length)
      throw new Error(
        `the bundle needs ${needed} fleet node(s) and this stack has ${current.length}; set stack.fleetNodeCount`,
      );
    if (this.diffs(doc, current).length === 0) return;
    await this.port.write(merge(current, doc), ctx.scenarioRunId);
    await ctx.runStackOp('fleet-apply', { allowDataLoss: ctx.allowDataLoss });
  }

  async verify(desired: unknown): Promise<LayerDiff[]> {
    return this.diffs(parseFleetDoc(desired), await this.port.read());
  }

  async snapshot(desired: unknown): Promise<unknown> {
    const doc = parseFleetDoc(desired);
    const current = await this.port.read();
    const nodes = doc.nodes.flatMap((n) => {
      const have = current[n.index];
      return have ? [portable(have, n.index)] : [];
    });
    return { apiVersion: SCENARIO_API_VERSION, kind: 'Fleet', nodes };
  }

  async restore(snapshot: unknown, ctx: LayerApplyContext): Promise<void> {
    await this.apply(snapshot, ctx);
  }
}
