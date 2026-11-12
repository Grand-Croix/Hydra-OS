import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { OP_LEASE_GATE } from '../../../runner/op-lease-gate';
import { ScenarioLeaseModule } from '../scenario-lease.module';
import { ScenarioLeaseService } from '../scenario-lease.service';

describe('ScenarioLeaseModule', () => {
  it('binds the stack-op gate token to the one lease service', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ScenarioLeaseModule] }).compile();
    expect(moduleRef.get(OP_LEASE_GATE)).toBe(moduleRef.get(ScenarioLeaseService));
    await moduleRef.close();
  });
});

describe('ScenarioLeaseService', () => {
  it('lets one stack lease block stack ops for everyone but its owner', () => {
    const lease = new ScenarioLeaseService();
    lease.acquire({ kind: 'stack', scenarioRunId: 'r1', label: 'netris-agent-upgrade', nodeIndex: null });
    expect(() => lease.assertStackFree('fleet-apply')).toThrow("scenario run 'netris-agent-upgrade' (r1)");
    expect(() => lease.assertStackFree('fleet-apply', 'r1')).not.toThrow();
  });

  it('allows node leases on different nodes and refuses the same node', () => {
    const lease = new ScenarioLeaseService();
    lease.acquire({ kind: 'node', scenarioRunId: 'a', label: 'lifecycle-quick', nodeIndex: 0 });
    lease.acquire({ kind: 'node', scenarioRunId: 'b', label: 'lifecycle-quick', nodeIndex: 1 });
    expect(() => lease.acquire({ kind: 'node', scenarioRunId: 'c', label: 'x', nodeIndex: 1 })).toThrow(
      ConflictException,
    );
    expect(() => lease.assertStackFree('fleet-apply')).not.toThrow();
  });

  it('refuses a stack lease while any lease is held, and frees on release', () => {
    const lease = new ScenarioLeaseService();
    lease.acquire({ kind: 'node', scenarioRunId: 'a', label: 'x', nodeIndex: 0 });
    expect(() => lease.acquire({ kind: 'stack', scenarioRunId: 'b', label: 'y', nodeIndex: null })).toThrow(
      ConflictException,
    );
    lease.release('a');
    expect(() => lease.acquire({ kind: 'stack', scenarioRunId: 'b', label: 'y', nodeIndex: null })).not.toThrow();
  });
});
