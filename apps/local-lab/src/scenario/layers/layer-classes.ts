import type { ZodLiteral, ZodObject, ZodRawShape, ZodType, ZodTypeDef } from 'zod';

import type { BaselineLayerId } from '../../contract';
import { FleetDocSchema, FleetLayer, TopologyFleetPort } from './fleet.layer';
import { HubDataLayer } from './hub-data.layer';
import { KnobsDocSchema, KnobsLayer, OverlayKnobPort } from './knobs.layer';
import { PinsDocSchema, PinsLayer } from './pins.layer';
import { TopologyLayer } from './topology.layer';
import { ServiceZonePort, ZonesDocSchema, ZonesLayer } from './zones.layer';

// kept apart from baseline-layer.ts so no layer file imports a module that imports it back
export const LAYER_PORT_PROVIDERS = [OverlayKnobPort, TopologyFleetPort, ServiceZonePort] as const;
/** The Nest module a layer needs for its own providers; the scenario module imports every entry. */
export const LAYER_MODULES = [] as const;
export const BASELINE_LAYER_CLASSES = [
  KnobsLayer,
  ZonesLayer,
  FleetLayer,
  HubDataLayer,
  TopologyLayer,
  PinsLayer,
] as const;

export type BaselineLayerDoc =
  | { schema: ZodType<unknown, ZodTypeDef, unknown>; kind: string }
  | { schema: null; reason: string };

const docOf = <S extends ZodRawShape & { kind: ZodLiteral<string> }>(
  schema: ZodObject<S, 'strict'>,
): BaselineLayerDoc => ({ schema, kind: schema.shape.kind.value });

const STUB = 'the layer is a stub with no document format yet; it reports itself unavailable, so preflight blocks it';

/** The schema object each layer parses its own document with; bundle import parses the same one. */
export const BASELINE_LAYER_DOCS: Readonly<Record<BaselineLayerId, BaselineLayerDoc>> = Object.freeze({
  knobs: docOf(KnobsDocSchema),
  zones: docOf(ZonesDocSchema),
  fleet: docOf(FleetDocSchema),
  hubData: { schema: null, reason: STUB },
  topology: { schema: null, reason: STUB },
  pins: docOf(PinsDocSchema),
});
