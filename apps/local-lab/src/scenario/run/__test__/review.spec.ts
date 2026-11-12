import { Controller } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { initContract } from '@ts-rest/core';
import { TsRestHandler } from '@ts-rest/nest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { contract as hubContract } from '@repo/api-client';
import { LabRoute } from '../../../common/lab-route';
import { contract, type LayerChange, type ResolvedRun } from '../../../contract';
import { buildReview, leaseFor } from '../review';
import { RouteCapabilityIndex, routeIdsOf } from '../route-capability-index';

@Controller()
class FixtureController {
  @TsRestHandler(contract.execMachine)
  @LabRoute({ capability: 'host-exec' })
  exec() {}

  @TsRestHandler(contract.getStatus)
  status() {}
}

const c = initContract();
const nested = c.router({
  core: c.router({ getServer: { method: 'GET', path: '/api/v1/servers/:id', responses: { 200: z.unknown() } } }),
  ping: { method: 'GET', path: '/ping', responses: { 200: z.unknown() } },
});

const resolved = (steps: ResolvedRun['steps']): ResolvedRun => ({
  runId: 'r',
  bundleId: 'unit',
  bundleVersion: '1.0.0',
  params: {},
  env: { os: 'linux', arch: 'x86_64', slot: 0 },
  anchors: {},
  target: { select: 'inventory', node: null },
  checks: [],
  steps,
  cleanup: [],
});

describe('routeIdsOf', () => {
  it('names nested routes by their key path', () => {
    expect([...routeIdsOf(nested).values()].sort()).toEqual(['core.getServer', 'ping']);
  });
});

describe('RouteCapabilityIndex', () => {
  it('reads each lab route capability from its handler and indexes the hub contract', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DiscoveryModule],
      controllers: [FixtureController],
      providers: [RouteCapabilityIndex],
    }).compile();
    await moduleRef.init();
    const index = moduleRef.get(RouteCapabilityIndex);

    expect(index.lab('execMachine')).toEqual({
      method: 'POST',
      path: contract.execMachine.path,
      capability: 'host-exec',
    });
    expect(index.lab('getStatus')?.capability).toBe('read');
    expect(index.exists('lab', 'listRuns')).toBe(false);
    expect(index.resolve('hub', 'listPrefixes')).toEqual({
      base: 'hub',
      method: 'GET',
      path: hubContract.listPrefixes.path,
    });
    expect(() => index.resolve('lab', 'listRuns')).toThrow("unknown lab route 'listRuns'");
    await moduleRef.close();
  });
});

describe('leaseFor', () => {
  it('leases the stack for a full reset or any baseline layer, else one node', () => {
    expect(leaseFor('full', [])).toBe('stack');
    expect(leaseFor('soft', ['knobs'])).toBe('stack');
    expect(leaseFor('soft', [])).toBe('node');
    expect(leaseFor('none', [])).toBe('node');
  });
});

describe('buildReview', () => {
  const steps: ResolvedRun['steps'] = [
    {
      id: 'a',
      step: 'hub.request',
      with: { route: 'core.getServer' },
      request: { base: 'hub', method: 'GET', path: '/api/v1/servers/:id' },
    },
    {
      id: 'b',
      step: 'lab.request',
      with: { route: 'execMachine', body: { cmd: 'id' } },
      request: { base: 'lab', method: 'POST', path: '/api/fleet/machines/:name/exec' },
    },
  ];
  const input = {
    resolved: resolved(steps),
    changes: [],
    reset: 'soft' as const,
    layers: [],
    pins: {},
    labCapability: (route: string) => (route === 'execMachine' ? ('host-exec' as const) : ('read' as const)),
  };

  it('lists every call and puts host commands in their own section', () => {
    const review = buildReview(input);
    expect(review.apiCalls.map((c) => [c.stepId, c.capability])).toEqual([
      ['a', 'hub'],
      ['b', 'host-exec'],
    ]);
    expect(review.hostExecCalls.map((c) => c.stepId)).toEqual(['b']);
  });

  it('lists the calls of the checks and cleanup phases with the steps, in phase order', () => {
    const [hubCall, execCall] = steps;
    const review = buildReview({
      ...input,
      resolved: { ...resolved([{ ...hubCall, id: 'step' }]), checks: [hubCall], cleanup: [execCall] },
    });
    expect(review.apiCalls.map((c) => c.stepId)).toEqual(['a', 'step', 'b']);
    expect(review.hostExecCalls.map((c) => c.stepId)).toEqual(['b']);
  });

  it('gives the same review the same digest and a changed review another', () => {
    expect(buildReview(input).digest).toBe(buildReview(input).digest);
    expect(buildReview({ ...input, reset: 'full' }).digest).not.toBe(buildReview(input).digest);
  });

  it('changes the digest when only the reset, the lease, the layer changes or the calls differ', () => {
    const base = buildReview(input).digest;
    const change: LayerChange = {
      layer: 'knobs',
      summary: '1 knob(s)',
      details: [],
      dataLoss: false,
      hostExec: false,
    };
    expect(buildReview({ ...input, reset: 'none' }).digest).not.toBe(base);
    expect(buildReview({ ...input, layers: ['knobs'] }).digest).not.toBe(base);
    expect(buildReview({ ...input, changes: [change] }).digest).not.toBe(base);
    expect(buildReview({ ...input, resolved: resolved(steps.slice(0, 1)) }).digest).not.toBe(base);
  });

  it('lists a layer change that runs host commands as a host-exec call, and the digest covers it', () => {
    const join: LayerChange = {
      layer: 'topology',
      summary: 'deploy lab-1 and join the host mesh',
      details: ['attach the host to lab-1'],
      dataLoss: false,
      hostExec: true,
    };
    const review = buildReview({ ...input, resolved: resolved([]), changes: [join] });
    expect(review.hostExecCalls).toEqual([
      {
        stepId: 'baseline:topology',
        base: 'lab',
        route: 'hostMeshUp',
        method: 'POST',
        path: '',
        capability: 'host-exec',
        body: { summary: join.summary, details: join.details },
      },
    ]);
    expect(review.apiCalls).toEqual([]);
    const quiet = buildReview({ ...input, resolved: resolved([]), changes: [{ ...join, hostExec: false }] });
    expect(quiet.hostExecCalls).toEqual([]);
    expect(review.digest).not.toBe(quiet.digest);
  });

  it('flags data loss and warns on a full reset and on a pin alias', () => {
    const review = buildReview({
      ...input,
      reset: 'full',
      pins: { 'stackDefaults.spoke.BROKKR_LIVE_VERSION': 'latest-prod' },
    });
    expect(review.dataLoss).toBe(true);
    expect(review.warnings).toEqual([
      'a full reset wipes all hub data and restarts the control center',
      "pin 'stackDefaults.spoke.BROKKR_LIVE_VERSION' is the moving alias 'latest-prod'",
    ]);
  });
});
