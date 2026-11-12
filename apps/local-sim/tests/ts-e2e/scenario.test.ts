import { afterAll, beforeAll, describe, it } from 'vitest';

import { scenarioStepTitle, scenarioSuiteName } from '@repo/local-lab-contract';

import { BridgeRedis } from './bridge-redis';
import { HubAdminClient } from './hub-client';
import { HubDB } from './hub-db';
import { step as announce, loadFleet, selectAnyDevice, selectInventoryDevice } from './lifecycle-helpers';
import { LifecycleRecorder } from './lifecycle-recorder';
import { resolveDataIp } from './plan/run-plan';
import { stepImplRegistry } from './plan/step-packs';
import type { PlanClients } from './plan/types';
import { ScenarioEngine, scenarioPhase, stepsFor, stepTimeoutMs } from './scenario/engine';
import { loadResolvedRun } from './scenario/load-run';
import { readState, statePath, writeState } from './scenario/state';

const run = loadResolvedRun();
const phase = scenarioPhase(process.env.SIM_SCENARIO_PHASE);
const stateFile = statePath(process.env, run.runId);
const steps = stepsFor(run, phase);

describe(scenarioSuiteName(run.bundleId, phase), () => {
  let clients: PlanClients | null = null;
  let recorder: LifecycleRecorder | null = null;
  let engine: ScenarioEngine | null = null;

  beforeAll(async () => {
    const saved = readState(stateFile, (message) => announce(message));
    engine = new ScenarioEngine(run, saved, {
      impls: stepImplRegistry(),
      clients: async () => {
        if (clients) return clients;
        const hubAdmin = new HubAdminClient();
        await hubAdmin.signIn();
        recorder = new LifecycleRecorder();
        await recorder.start();
        clients = { hubAdmin, hubDb: HubDB.fromEnv(), bridgeRedis: BridgeRedis.fromEnv(), fleet: loadFleet() };
        return clients;
      },
      selectDevice: (c, { select, node }) =>
        select === 'any' ? selectAnyDevice(c.hubDb, c.fleet, node) : selectInventoryDevice(c.hubDb, c.fleet, node),
      resolveDataIp,
      emit: (message) => announce(message),
      persist: (state) => writeState(stateFile, state),
    });
  });

  afterAll(async () => {
    await recorder?.stop();
    await clients?.hubDb.prisma.$disconnect();
    await clients?.bridgeRedis.disconnect();
  });

  for (const s of steps) {
    it(scenarioStepTitle(s), { timeout: stepTimeoutMs(s) }, async ({ skip }) => {
      if (!engine) throw new Error('the scenario engine did not start');
      const outcome = await engine.runStep(s, phase);
      if (outcome.status === 'skipped') skip(outcome.reason);
    });
  }
});
