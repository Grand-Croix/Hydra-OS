import { bringupReady, deriveFleetStatus, type FleetProgress } from '../fleet-health';
import type { PcProcess } from '../proc-health';

const proc = (o: Partial<PcProcess>): PcProcess => ({ name: 'fleet', status: 'Running', ...o });
const prog = (o: Partial<FleetProgress>): FleetProgress => ({
  phase: 'up',
  step: 'power-on',
  label: 'powering on',
  node: 'cpu-1',
  index: 1,
  total: 4,
  stepOrdinal: 7,
  stepCount: 9,
  startedAt: 1000,
  updatedAt: 1100,
  error: null,
  ...o,
});
const NOW = 1124_000;

describe('deriveFleetStatus', () => {
  it('ready when Running + Ready, with VM count + stepOrdinal passthrough', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({ step: 'ready', stepOrdinal: 8 }), 4, 4, NOW);
    expect(s.health).toBe('ready');
    expect(s.detail).toBe('ready · 4/4 VMs running');
    expect(s.stepOrdinal).toBe(8);
    expect(s.stepCount).toBe(9);
  });

  it('degraded (not ready) when a spoke that serves the boot chain is down', () => {
    const s = deriveFleetStatus(
      proc({ is_ready: 'Ready' }),
      prog({ step: 'ready', stepOrdinal: 8 }),
      4,
      4,
      NOW,
      undefined,
      ['spoke'],
    );
    expect(s.health).toBe('degraded');
    expect(s.detail).toContain('4/4 VMs running');
    expect(s.detail).toContain('spoke down');
    expect(s.machinesRunning).toBe(4);
  });

  it('leaves a fleet that is not itself ready alone — a down spoke does not mask coming-up', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Not Ready' }), prog({}), 4, 0, NOW, undefined, ['spoke']);
    expect(s.health).toBe('coming-up');
  });

  it('coming-up with label/counts/elapsed', () => {
    const s = deriveFleetStatus(
      proc({ is_ready: 'Not Ready' }),
      prog({
        step: 'build-ipxe',
        stepOrdinal: 4,
        label: 'building per-VM iPXE binary for cpu-3',
        node: 'cpu-3',
        index: 3,
        total: 4,
      }),
      4,
      0,
      NOW,
    );
    expect(s.health).toBe('coming-up');
    expect(s.detail).toContain('building per-VM iPXE binary for cpu-3 (3/4)');
    expect(s.detail).toContain('2m04s');
  });

  it('coming-up when Pending', () => {
    expect(deriveFleetStatus(proc({ status: 'Pending', is_ready: '-' }), null, 4, 0, NOW).health).toBe('coming-up');
  });

  it('STOPPED (not failed) when stopped/cancelled — Completed with negative exit (the nuke incident)', () => {
    const s = deriveFleetStatus(
      proc({ status: 'Completed', is_ready: '-', exit_code: -1 }),
      prog({ phase: 'init', step: 'build-ipxe' }),
      4,
      0,
      NOW,
    );
    expect(s.health).toBe('stopped');
    expect(s.detail).toMatch(/click Start/);
  });

  it('STOPPED (not failed) on a termination-signal exit — pc stop/restart yields 128+signum (e.g. 143)', () => {
    expect(
      deriveFleetStatus(proc({ status: 'Completed', is_ready: '-', exit_code: 143 }), null, 4, 0, NOW).health,
    ).toBe('stopped');
    expect(deriveFleetStatus(proc({ status: 'Stopped', is_ready: '-', exit_code: 143 }), null, 4, 0, NOW).health).toBe(
      'stopped',
    );
  });

  it('failed on a real crash (Error / positive exit / recorded error)', () => {
    expect(deriveFleetStatus(proc({ status: 'Error', exit_code: 1 }), null, 4, 0, NOW).health).toBe('failed');
    expect(deriveFleetStatus(proc({ status: 'Completed', exit_code: 2 }), null, 4, 0, NOW).health).toBe('failed');
    expect(
      deriveFleetStatus(
        proc({ status: 'Completed', exit_code: 0 }),
        prog({ error: 'preflight failed: ipmi_sim missing' }),
        4,
        0,
        NOW,
      ).health,
    ).toBe('failed');
  });

  it('disabled / idle', () => {
    expect(deriveFleetStatus(proc({ status: 'Disabled' }), null, 4, 0, NOW).health).toBe('disabled');
    expect(deriveFleetStatus(undefined, null, 4, 0, NOW).health).toBe('idle');
  });

  it('surfaces lastError in the failed detail when the engine recorded none', () => {
    const failed = deriveFleetStatus(proc({ status: 'Error', exit_code: 1 }), null, 4, 0, NOW, 'boom from stderr');
    expect(failed.health).toBe('failed');
    expect(failed.detail).toBe('boom from stderr');
  });

  it('never promotes a log tail to the detail of a clean stop', () => {
    const stopped = deriveFleetStatus(
      proc({ status: 'Completed', is_ready: '-', exit_code: -1 }),
      null,
      4,
      0,
      NOW,
      'RTNETLINK answers: No such process',
    );
    expect(stopped.health).toBe('stopped');
    expect(stopped.detail).not.toContain('RTNETLINK');
  });

  it('prefers the engine-recorded prog.error over lastError', () => {
    const s = deriveFleetStatus(
      proc({ status: 'Completed', exit_code: 0 }),
      prog({ error: 'fleet init failed: spoke could not serve …' }),
      4,
      0,
      NOW,
      'less-specific tail line',
    );
    expect(s.health).toBe('failed');
    expect(s.detail).toBe('fleet init failed: spoke could not serve …');
  });

  it('carries the accelerator and how it was chosen through to the card', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({ accel: 'tcg', accelForced: true }), 4, 4, NOW);
    expect(s.accel).toBe('tcg');
    expect(s.accelForced).toBe(true);
  });

  it('carries the accelerator while the fleet is still coming up', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Not Ready' }), prog({ accel: 'tcg', accelForced: false }), 4, 0, NOW);
    expect(s.health).toBe('coming-up');
    expect(s.accel).toBe('tcg');
    expect(s.accelForced).toBe(false);
  });

  it('leaves the accelerator null when no progress record exists', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), null, 4, 4, NOW);
    expect(s.accel).toBeNull();
    expect(s.accelForced).toBeNull();
  });

  it('keeps fleet health ready under emulation — tcg is slow, not degraded', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({ accel: 'tcg', accelForced: false }), 4, 4, NOW);
    expect(s.health).toBe('ready');
  });
});

describe('deriveFleetStatus — bare-metal vocabulary and unreachable machines', () => {
  it('says machines, not VMs, when the bare-metal plane is on', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 3, 3, NOW, undefined, [], {
      planes: { vm: false, baremetal: true },
    });

    expect(s.detail).toContain('3/3 machines running');
    expect(s.detail).not.toContain('VMs');
  });

  it('keeps saying VMs when only the vm plane is on', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 3, 3, NOW, undefined, [], {
      planes: { vm: true, baremetal: false },
    });

    expect(s.detail).toContain('3/3 VMs running');
  });

  it('says machines when both planes are on', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 5, 5, NOW, undefined, [], {
      planes: { vm: true, baremetal: true },
    });

    expect(s.detail).toContain('5/5 machines running');
  });

  it('says VMs when the planes are unknown', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 3, 3, NOW, undefined, [], { planes: null });

    expect(s.detail).toContain('3/3 VMs running');
  });

  it('names unreachable machines rather than letting them read as powered off', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 3, 1, NOW, undefined, [], {
      planes: { vm: false, baremetal: true },
      unreachable: 2,
    });

    expect(s.detail).toContain('1/3 machines running');
    expect(s.detail).toContain('2 unreachable');
  });

  it('says nothing about unreachable machines when there are none', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 3, 3, NOW, undefined, [], {
      planes: { vm: false, baremetal: true },
      unreachable: 0,
    });

    expect(s.detail).not.toContain('unreachable');
  });

  it('uses the bare-metal noun in the degraded boot-chain message too', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 2, 2, NOW, undefined, ['spoke'], {
      planes: { vm: false, baremetal: true },
    });

    expect(s.health).toBe('degraded');
    expect(s.detail).toContain('the machines have no boot chain');
  });
});

describe('deriveFleetStatus — dormant discoverable nodes', () => {
  it('names the dormant nodes after the running count and carries the count through', () => {
    const s = deriveFleetStatus(
      proc({ is_ready: 'Ready' }),
      prog({ step: 'ready', stepOrdinal: 8 }),
      4,
      4,
      NOW,
      undefined,
      [],
      { dormant: 2 },
    );

    expect(s.health).toBe('ready');
    expect(s.detail).toBe('ready · 4/4 VMs running · 2 dormant');
    expect(s.machinesDormant).toBe(2);
    expect(s.machinesDormantOn).toBe(0);
  });

  it('names how many dormant nodes are on after the dormant count', () => {
    const s = deriveFleetStatus(
      proc({ is_ready: 'Ready' }),
      prog({ step: 'ready', stepOrdinal: 8 }),
      4,
      4,
      NOW,
      undefined,
      [],
      { dormant: 2, dormantOn: 1 },
    );

    expect(s.detail).toBe('ready · 4/4 VMs running · 2 dormant (1 on)');
    expect(s.machinesDormantOn).toBe(1);
  });

  it('says nothing about dormant nodes when there are none', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 4, 4, NOW);

    expect(s.detail).not.toContain('dormant');
    expect(s.machinesDormant).toBe(0);
    expect(s.machinesDormantOn).toBe(0);
  });

  it('keeps the dormant count in the degraded boot-chain detail', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Ready' }), prog({}), 4, 4, NOW, undefined, ['spoke'], {
      dormant: 1,
    });

    expect(s.health).toBe('degraded');
    expect(s.detail).toContain('4/4 VMs running · 1 dormant');
  });

  it('carries the dormant count while the fleet is still coming up', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Not Ready' }), prog({}), 4, 0, NOW, undefined, [], { dormant: 2 });

    expect(s.health).toBe('coming-up');
    expect(s.machinesDormant).toBe(2);
  });
});

describe('deriveFleetStatus — a supervisor that exited after the fleet came up', () => {
  it('reads a clean supervisor exit with every machine running as ready', () => {
    const s = deriveFleetStatus(proc({ status: 'Completed', is_ready: '-', exit_code: -1 }), null, 6, 6, NOW);
    expect(s.health).toBe('ready');
    expect(s.detail).toBe('ready · 6/6 VMs running');
  });

  it('still names a down spoke for such a fleet', () => {
    const s = deriveFleetStatus(proc({ status: 'Completed', exit_code: 0 }), null, 6, 6, NOW, undefined, ['spoke']);
    expect(s.health).toBe('degraded');
  });

  it('keeps a clean exit with machines missing stopped', () => {
    expect(deriveFleetStatus(proc({ status: 'Completed', exit_code: -1 }), null, 6, 5, NOW).health).toBe('stopped');
  });

  it('keeps a crashed supervisor failed however many machines run', () => {
    expect(deriveFleetStatus(proc({ status: 'Error', exit_code: 1 }), null, 6, 6, NOW).health).toBe('failed');
    expect(
      deriveFleetStatus(proc({ status: 'Completed', exit_code: 0 }), prog({ error: 'init failed' }), 6, 6, NOW).health,
    ).toBe('failed');
  });

  it('reads a crashed supervisor as ready once a later apply brought every machine up', () => {
    const s = deriveFleetStatus(proc({ status: 'Error', exit_code: 1 }), prog({ step: 'ready' }), 6, 6, NOW);
    expect(s.health).toBe('ready');
    expect(s.detail).toBe('ready · 6/6 VMs running');
  });

  it('reads a restarting supervisor as coming-up, never stopped — click Start', () => {
    for (const status of ['Restarting', 'Launched']) {
      expect(deriveFleetStatus(proc({ status }), prog({}), 6, 0, NOW).health).toBe('coming-up');
    }
  });

  it('reads a Completed supervisor with a tearing-down record as stopping', () => {
    const s = deriveFleetStatus(
      proc({ status: 'Completed', exit_code: -1 }),
      prog({ phase: 'down', step: 'tearing-down' }),
      6,
      3,
      NOW,
    );
    expect(s.health).toBe('stopped');
    expect(s.detail.startsWith('stopping')).toBe(true);
  });

  it('a crash after a clean teardown does not report the stale tearing-down step or a growing elapsed', () => {
    const s = deriveFleetStatus(
      proc({ status: 'Error', exit_code: 1 }),
      prog({ phase: 'down', step: 'tearing-down', startedAt: 1000 }),
      6,
      0,
      NOW,
    );
    expect(s.step).toBeNull();
    expect(s.phase).toBeNull();
    expect(s.elapsedSec).toBeNull();
    expect(s.health).toBe('failed');
  });

  it('never reads an empty fleet as ready from a stopped supervisor', () => {
    expect(deriveFleetStatus(proc({ status: 'Completed', exit_code: -1 }), null, 0, 0, NOW).health).toBe('stopped');
  });
});

describe('deriveFleetStatus — an enrollment stall during per-node init', () => {
  const nowSec = NOW / 1000;
  const perNode = (updatedAgoSec: number) =>
    prog({
      phase: 'init',
      step: 'build-ipxe',
      label: 'per-node init for cpu-1',
      node: 'cpu-1',
      index: 1,
      total: 6,
      updatedAt: nowSec - updatedAgoSec,
      startedAt: nowSec - updatedAgoSec - 60,
    });

  it('names the enrollment mismatch and the full reset once per-node init stops moving for 5 minutes', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Not Ready' }), perNode(301), 6, 0, NOW);
    expect(s.health).toBe('coming-up');
    expect(s.detail).toContain('per-node init for cpu-1 (1/6)');
    expect(s.detail).toContain('no progress for 5m01s');
    expect(s.detail).toContain('enrollment');
    expect(s.detail).toContain('task local:reset');
  });

  it('says nothing about enrollment while per-node init is still moving', () => {
    const s = deriveFleetStatus(proc({ is_ready: 'Not Ready' }), perNode(120), 6, 0, NOW);
    expect(s.detail).not.toContain('enrollment');
  });

  it('applies the stall hint only to per-node init', () => {
    const s = deriveFleetStatus(
      proc({ is_ready: 'Not Ready' }),
      prog({ step: 'build-live-img', updatedAt: nowSec - 900, startedAt: nowSec - 960 }),
      6,
      0,
      NOW,
    );
    expect(s.detail).not.toContain('enrollment');
  });
});

describe('bringupReady', () => {
  it('bringupReady accepts only phase up, step ready and no error', () => {
    expect(bringupReady(null)).toBe(false);
    expect(bringupReady(prog({ step: 'power-on' }))).toBe(false);
    expect(bringupReady(prog({ step: 'ready', error: 'virsh define failed' }))).toBe(false);
    expect(bringupReady(prog({ phase: 'up', step: 'ready' }))).toBe(true);
  });
});
