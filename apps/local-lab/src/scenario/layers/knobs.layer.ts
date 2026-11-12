import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import {
  APPLY_ACTION,
  type ApplyAction,
  type ApplyClass,
  ApplyClassSchema,
  applySatisfies,
  type ConfigTreeEntry,
  type LayerChange,
  type LayerDiff,
  type PreflightItem,
  SCENARIO_API_VERSION,
} from '../../contract';
import { PORTS } from '../../ports';
import { OverlayStoreService } from '../../services/overlay-store';
import { devenvRoot } from '../../services/paths';
import { STACK_OPS } from '../../stack/stack-ops';
import { parseVersioned } from '../bundle/bundle-codec';
import type {
  BaselineLayer,
  LayerApplyContext,
  LayerCapture,
  LayerCaptureInput,
  LayerRequirement,
} from './baseline-layer';
import { MOVING_INPUT_PATHS } from './moving-inputs';

/** YAML hands a bare `8080` or `true` over typed; the overlay holds every knob value as text. */
export const KnobTextSchema = z
  .union([z.string(), z.number(), z.boolean()], {
    errorMap: () => ({ message: 'a knob value is a string, a number or a boolean' }),
  })
  .transform(String);

export const KnobsDocSchema = z
  .object({
    apiVersion: z.literal(SCENARIO_API_VERSION),
    kind: z.literal('StackKnobs'),
    set: z.record(z.string(), KnobTextSchema.nullable()),
  })
  .strict();
export type KnobsDoc = z.infer<typeof KnobsDocSchema>;

const parseKnobsDoc = (doc: unknown): KnobsDoc => parseVersioned(KnobsDocSchema, doc, 'StackKnobs');

export interface KnobPort {
  tree(): ConfigTreeEntry[];
  /** `owner` is the scenario run writing, so the stack lease it holds admits the write. */
  set(entries: Record<string, string | null>, owner: string): Promise<void>;
  ports(): number[];
  checkoutPath(): string;
}

@Injectable()
export class OverlayKnobPort implements KnobPort {
  constructor(
    @Inject(OverlayStoreService) private readonly overlay: Pick<OverlayStoreService, 'configTree' | 'setStackConfig'>,
  ) {}

  tree(): ConfigTreeEntry[] {
    return this.overlay.configTree().entries;
  }

  async set(entries: Record<string, string | null>, owner: string): Promise<void> {
    const { rejected } = await this.overlay.setStackConfig({ entries }, owner);
    if (rejected.length > 0)
      throw new Error(`the stack refused ${rejected.map((r) => `${r.path} (${r.reason})`).join(', ')}`);
  }

  // a per-instance pair contributes its base, the port instance 0 binds
  ports(): number[] {
    return Object.values(PORTS).map((v) => (typeof v === 'number' ? v : v.base));
  }

  checkoutPath(): string {
    return devenvRoot();
  }
}

// the contract declares the classes weakest to strongest
const APPLY_ORDER: readonly ApplyClass[] = ApplyClassSchema.options;

/** The fewest actions that clear every class, weakest first; never escalates two unrelated classes to a reinit. */
export function actionsFor(classes: (ApplyClass | null)[]): ApplyAction[] {
  const outstanding = [...new Set(classes.map((c) => c ?? 'redeploy'))].sort(
    (a, b) => APPLY_ORDER.indexOf(b) - APPLY_ORDER.indexOf(a),
  );
  const performed: ApplyClass[] = [];
  for (const c of outstanding) if (!performed.some((p) => applySatisfies(p, c))) performed.push(c);
  return performed
    .sort((a, b) => APPLY_ORDER.indexOf(a) - APPLY_ORDER.indexOf(b))
    .flatMap((c) => {
      const action = APPLY_ACTION[c];
      return action ? [action] : [];
    });
}

const PINS_OWNED: ReadonlySet<string> = new Set(MOVING_INPUT_PATHS);
const pinsOwned = (path: string) => `'${path}' belongs to the pins layer`;

export class KnobWriter {
  constructor(private readonly port: KnobPort) {}

  private lookup(path: string): { ok: true; entry: ConfigTreeEntry } | { ok: false; reason: string } {
    const found = this.port.tree().find((e) => e.path === path);
    if (!found) return { ok: false, reason: `knob path '${path}' does not exist on this checkout` };
    if (found.secret) return { ok: false, reason: `'${path}' is a secret, which a bundle cannot carry` };
    if (found.portable === false) return { ok: false, reason: `'${path}' is slot- or host-specific` };
    return { ok: true, entry: found };
  }

  /** Why a bundle cannot set `path` on this checkout; null when it can. */
  problem(path: string): string | null {
    const found = this.lookup(path);
    return found.ok ? null : found.reason;
  }

  private entry(path: string): ConfigTreeEntry {
    const found = this.lookup(path);
    if (!found.ok) throw new Error(found.reason);
    return found.entry;
  }

  current(path: string): string | null {
    const e = this.entry(path);
    return e.overridden ? e.value : null;
  }

  private changes(set: Record<string, string | null>) {
    return Object.entries(set).flatMap(([path, want]) => {
      const e = this.entry(path);
      const target = want ?? e.default;
      return e.value === target ? [] : [{ path, want, now: e.value, target, applyClass: e.applyClass }];
    });
  }

  plan(set: Record<string, string | null>): string[] {
    return this.changes(set).map((c) => `${c.path}: ${c.now ?? 'unset'} → ${c.target ?? 'unset'}`);
  }

  /** Whether applying `set` runs a stack op the catalog marks destructive, so the run must confirm data loss. */
  losesData(set: Record<string, string | null>): boolean {
    return actionsFor(this.changes(set).map((c) => c.applyClass)).some(
      (a) => a.kind === 'stack-op' && STACK_OPS.some((op) => op.id === a.opId && op.destructive),
    );
  }

  async write(set: Record<string, string | null>, ctx: LayerApplyContext): Promise<void> {
    const changes = this.changes(set);
    if (changes.length === 0) return;
    await this.port.set(Object.fromEntries(changes.map((c) => [c.path, c.want])), ctx.scenarioRunId);
    for (const action of actionsFor(changes.map((c) => c.applyClass))) await ctx.applyAction(action);
  }

  verify(layer: 'knobs' | 'pins', set: Record<string, string | null>): LayerDiff[] {
    return Object.entries(set).flatMap(([path, want]): LayerDiff[] => {
      const e = this.port.tree().find((x) => x.path === path);
      if (!e) return [{ layer, kind: 'missing', key: path, field: null, expected: want, actual: null }];
      const target = want ?? e.default;
      return e.value === target
        ? []
        : [{ layer, kind: 'field-diff', key: path, field: 'value', expected: target, actual: e.value }];
    });
  }

  snapshot(set: Record<string, string | null>): Record<string, string | null> {
    return Object.fromEntries(Object.keys(set).map((path) => [path, this.current(path)]));
  }
}

@Injectable()
export class KnobsLayer implements BaselineLayer {
  readonly id = 'knobs';
  private readonly writer: KnobWriter;

  constructor(@Inject(OverlayKnobPort) private readonly port: KnobPort) {
    this.writer = new KnobWriter(port);
  }

  requires(): LayerRequirement {
    return { ok: true };
  }

  async capture(_input?: LayerCaptureInput): Promise<LayerCapture> {
    const ports = this.port.ports().map((p) => `:${p}`);
    const checkout = this.port.checkoutPath();
    const set: Record<string, string | null> = {};
    const excluded: { path: string; reason: string }[] = [];
    for (const e of this.port.tree()) {
      if (e.overridden !== true || !e.writable || PINS_OWNED.has(e.path)) continue;
      const value = e.value ?? '';
      if (e.secret) excluded.push({ path: e.path, reason: 'secret' });
      else if (e.portable === false) excluded.push({ path: e.path, reason: 'slot- or host-specific' });
      else if (ports.some((p) => value.includes(p))) excluded.push({ path: e.path, reason: 'embeds a slot port' });
      else if (value.includes(checkout)) excluded.push({ path: e.path, reason: 'embeds the checkout path' });
      else set[e.path] = e.value;
    }
    return {
      available: true,
      reason: null,
      doc: { apiVersion: SCENARIO_API_VERSION, kind: 'StackKnobs', set },
      excluded,
    };
  }

  private parse(desired: unknown): KnobsDoc['set'] {
    const { set } = parseKnobsDoc(desired);
    const owned = Object.keys(set).find((path) => PINS_OWNED.has(path));
    if (owned !== undefined) throw new Error(pinsOwned(owned));
    return set;
  }

  // preflight runs these first, so a plan or apply that still throws on one is a skipped preflight
  async checks(desired: unknown): Promise<PreflightItem[]> {
    return Object.keys(parseKnobsDoc(desired).set).flatMap((path): PreflightItem[] => {
      const problem = PINS_OWNED.has(path) ? pinsOwned(path) : this.writer.problem(path);
      return problem === null
        ? []
        : [{ id: `knobs:${path}`, label: `knob ${path}`, status: 'fail', detail: problem, fix: null }];
    });
  }

  async plan(desired: unknown): Promise<LayerChange | null> {
    const set = this.parse(desired);
    const details = this.writer.plan(set);
    return details.length === 0
      ? null
      : {
          layer: 'knobs',
          summary: `${details.length} knob(s)`,
          details,
          dataLoss: this.writer.losesData(set),
          hostExec: false,
        };
  }

  async apply(desired: unknown, ctx: LayerApplyContext): Promise<void> {
    await this.writer.write(this.parse(desired), ctx);
  }

  async verify(desired: unknown): Promise<LayerDiff[]> {
    return this.writer.verify('knobs', this.parse(desired));
  }

  async snapshot(desired: unknown): Promise<unknown> {
    return {
      apiVersion: SCENARIO_API_VERSION,
      kind: 'StackKnobs',
      set: this.writer.snapshot(this.parse(desired)),
    };
  }

  async restore(snapshot: unknown, ctx: LayerApplyContext): Promise<void> {
    await this.apply(snapshot, ctx);
  }
}
