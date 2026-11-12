import { CORE_STEP_IDS, CORE_STEP_SPECS, NETWORK_STEP_IDS } from '@repo/local-lab-contract';
import { describe, expect, it, vi } from 'vitest';

import { CORE_STEP_LOADERS } from './core';
import { NETWORK_STEP_LOADERS } from './network';

vi.mock('../steps', () => ({ getStep: () => ({ parseParams: (raw: unknown) => raw, exec: async () => undefined }) }));
vi.mock('../run-plan', () => ({ preparePlan: (plan: unknown) => plan, runPreparedPlan: async () => undefined }));

describe('step catalog pin', () => {
  it('implements every core spec and nothing else', () => {
    expect(Object.keys(CORE_STEP_LOADERS).sort()).toEqual([...CORE_STEP_IDS].sort());
  });

  it('implements every network spec and nothing else', () => {
    expect(Object.keys(NETWORK_STEP_LOADERS).sort()).toEqual([...NETWORK_STEP_IDS].sort());
  });

  it('declares requires.device on every core spec as its implementation needsDevice', async () => {
    const declared: Record<string, boolean> = {};
    const implemented: Record<string, boolean> = {};
    for (const id of CORE_STEP_IDS) {
      declared[id] = CORE_STEP_SPECS[id].requires.device;
      implemented[id] = (await CORE_STEP_LOADERS[id]()).needsDevice;
    }
    expect(declared).toEqual(implemented);
  });

  it('refuses a with key the contract does not declare, on every core step', async () => {
    const accepted: string[] = [];
    for (const id of CORE_STEP_IDS) {
      const impl = await CORE_STEP_LOADERS[id]();
      const step = { id: 's', step: id, with: {}, that: 'true' };
      try {
        impl.parseArgs({ undeclared: 1 }, step);
        accepted.push(id);
      } catch {
        continue;
      }
    }
    expect(accepted).toEqual([]);
  });
});
