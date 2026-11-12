import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { type LayerChange, type LayerDiff, SCENARIO_API_VERSION } from '../../contract';
import { parseVersioned } from '../bundle/bundle-codec';
import type { BaselineLayer, LayerApplyContext, LayerCapture, LayerRequirement } from './baseline-layer';
import { type KnobPort, KnobTextSchema, KnobWriter, OverlayKnobPort } from './knobs.layer';
import { MOVING_ALIAS, MOVING_INPUT_PATHS } from './moving-inputs';

const PIN_PATHS: ReadonlySet<string> = new Set(MOVING_INPUT_PATHS);

const PinPathSchema = z.string().refine(
  (path) => PIN_PATHS.has(path),
  (path) => ({ message: `'${path}' is not a pin; a pins document holds only ${MOVING_INPUT_PATHS.join(', ')}` }),
);

export const PinsDocSchema = z
  .object({
    apiVersion: z.literal(SCENARIO_API_VERSION),
    kind: z.literal('Pins'),
    set: z.record(PinPathSchema, KnobTextSchema),
  })
  .strict();

const PinsSnapshotSchema = PinsDocSchema.extend({ set: z.record(PinPathSchema, KnobTextSchema.nullable()) });

@Injectable()
export class PinsLayer implements BaselineLayer {
  readonly id = 'pins';
  private readonly writer: KnobWriter;

  constructor(@Inject(OverlayKnobPort) private readonly port: KnobPort) {
    this.writer = new KnobWriter(port);
  }

  requires(): LayerRequirement {
    return { ok: true };
  }

  async capture(): Promise<LayerCapture> {
    const set: Record<string, string> = {};
    const excluded: { path: string; reason: string }[] = [];
    for (const path of MOVING_INPUT_PATHS) {
      const e = this.port.tree().find((x) => x.path === path);
      const value = e?.value ?? null;
      if (value === null) continue;
      if (MOVING_ALIAS.test(value))
        excluded.push({ path, reason: `moving alias '${value}'; set a concrete version to pin it` });
      else set[path] = value;
    }
    return { available: true, reason: null, doc: { apiVersion: SCENARIO_API_VERSION, kind: 'Pins', set }, excluded };
  }

  async plan(desired: unknown): Promise<LayerChange | null> {
    const details = this.writer.plan(parseVersioned(PinsDocSchema, desired, 'Pins').set);
    return details.length === 0
      ? null
      : { layer: 'pins', summary: `${details.length} pin(s)`, details, dataLoss: false, hostExec: false };
  }

  async apply(desired: unknown, ctx: LayerApplyContext): Promise<void> {
    await this.writer.write(parseVersioned(PinsDocSchema, desired, 'Pins').set, ctx);
  }

  async verify(desired: unknown): Promise<LayerDiff[]> {
    return this.writer.verify('pins', parseVersioned(PinsDocSchema, desired, 'Pins').set);
  }

  // a snapshot may hold null (the path was unset), which a Pins document cannot carry
  async snapshot(desired: unknown): Promise<unknown> {
    return {
      apiVersion: SCENARIO_API_VERSION,
      kind: 'Pins',
      set: this.writer.snapshot(parseVersioned(PinsDocSchema, desired, 'Pins').set),
    };
  }

  async restore(snapshot: unknown, ctx: LayerApplyContext): Promise<void> {
    await this.writer.write(parseVersioned(PinsSnapshotSchema, snapshot, 'Pins').set, ctx);
  }
}
