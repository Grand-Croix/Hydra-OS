import { createHash } from 'node:crypto';

import type { RouteCapability } from '../../common/lab-capability';
import type { ApiCall, BaselineLayerId, LayerChange, ResetMode, ResolvedRun, ScenarioReview } from '../../contract';
import { MOVING_ALIAS } from '../layers/moving-inputs';

export function leaseFor(reset: ResetMode, layers: readonly BaselineLayerId[]): 'stack' | 'node' {
  return reset === 'full' || layers.length > 0 ? 'stack' : 'node';
}

// a layer that runs host commands has no route of its own, so the review lists the host mesh join it performs
const hostExecLayerCall = (change: LayerChange): ApiCall => ({
  stepId: `baseline:${change.layer}`,
  base: 'lab',
  route: 'hostMeshUp',
  method: 'POST',
  path: '',
  capability: 'host-exec',
  body: { summary: change.summary, details: change.details },
});

export interface ReviewInput {
  resolved: ResolvedRun;
  changes: LayerChange[];
  reset: ResetMode;
  layers: readonly BaselineLayerId[];
  pins: Record<string, string>;
  labCapability(route: string): RouteCapability;
}

export function buildReview(input: ReviewInput): ScenarioReview {
  const { resolved } = input;
  const apiCalls: ApiCall[] = [...resolved.checks, ...resolved.steps, ...resolved.cleanup].flatMap((s) => {
    if (!s.request) return [];
    const route = String(s.with.route);
    return [
      {
        stepId: s.id,
        base: s.request.base,
        route,
        method: s.request.method,
        path: s.request.path,
        // a hub call acts as the seeded Owner and has no host access
        capability: s.request.base === 'hub' ? 'hub' : input.labCapability(route),
        body: s.with.body,
      },
    ];
  });
  const warnings = [
    ...(input.reset === 'full' ? ['a full reset wipes all hub data and restarts the control center'] : []),
    ...Object.entries(input.pins)
      .filter(([, v]) => MOVING_ALIAS.test(v))
      .map(([path, v]) => `pin '${path}' is the moving alias '${v}'`),
  ];
  const lease = leaseFor(input.reset, input.layers);
  // the digest covers what the user confirms, so a start whose review changed since is refused
  const body = { reset: input.reset, lease, changes: input.changes, apiCalls };
  return {
    ...body,
    hostExecCalls: [
      ...input.changes.filter((c) => c.hostExec).map(hostExecLayerCall),
      ...apiCalls.filter((c) => c.capability === 'host-exec'),
    ],
    dataLoss: input.reset === 'full' || input.changes.some((c) => c.dataLoss),
    warnings,
    digest: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
  };
}
