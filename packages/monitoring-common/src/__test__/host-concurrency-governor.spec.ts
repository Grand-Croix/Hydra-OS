import { describe, expect, it } from 'vitest';

import { HostConcurrencyGovernor } from '../host-concurrency-governor';
import { deferred } from './deferred';

function tracker() {
  const state = { active: 0, max: 0 };
  return {
    state,
    task: async () => {
      state.active += 1;
      state.max = Math.max(state.max, state.active);
      await Promise.resolve();
      state.active -= 1;
    },
  };
}

describe('HostConcurrencyGovernor', () => {
  it('bounds redfish probes per host to the configured permit count', async () => {
    const governor = new HostConcurrencyGovernor(() => ({ redfish: 2, ipmi: 1 }));
    const { state, task } = tracker();

    await Promise.all(Array.from({ length: 8 }, () => governor.run('device-a', 'redfish', task)));

    expect(state.max).toBe(2);
  });

  it('runs a single host redfish and ipmi on independent permits', async () => {
    const governor = new HostConcurrencyGovernor(() => ({ redfish: 1, ipmi: 1 }));
    const order: string[] = [];
    const ipmiGate = deferred();

    const ipmi = governor.run('device-a', 'ipmi', async () => {
      order.push('ipmi:start');
      await ipmiGate.promise;
      order.push('ipmi:end');
    });
    const redfish = governor.run('device-a', 'redfish', async () => {
      order.push('redfish');
    });

    await Promise.resolve();
    expect(order).toEqual(['ipmi:start', 'redfish']);

    ipmiGate.resolve();
    await Promise.all([ipmi, redfish]);
  });

  it('does not let one host block another', async () => {
    const governor = new HostConcurrencyGovernor(() => ({ redfish: 1, ipmi: 1 }));
    const order: string[] = [];
    const gate = deferred();

    const blocked = governor.run('device-a', 'redfish', async () => {
      order.push('a:start');
      await gate.promise;
    });
    const other = governor.run('device-b', 'redfish', async () => {
      order.push('b:ran');
    });

    await Promise.resolve();
    expect(order).toEqual(['a:start', 'b:ran']);

    gate.resolve();
    await Promise.all([blocked, other]);
  });

  it('clamps a permit of zero up to one so a host never deadlocks', async () => {
    const governor = new HostConcurrencyGovernor(() => ({ redfish: 0, ipmi: 0 }));
    await expect(governor.run('device-a', 'redfish', async () => 'ok')).resolves.toBe('ok');
    await expect(governor.run('device-a', 'ipmi', async () => 'ok')).resolves.toBe('ok');
  });

  it('applies a changed limit to the next call on a host, so a zone can raise it without a restart', async () => {
    let limits = { redfish: 1, ipmi: 1 };
    const governor = new HostConcurrencyGovernor(() => limits);
    const { state, task } = tracker();

    await Promise.all(Array.from({ length: 4 }, () => governor.run('device-a', 'redfish', task)));
    expect(state.max).toBe(1);

    limits = { redfish: 3, ipmi: 1 };
    await Promise.all(Array.from({ length: 6 }, () => governor.run('device-a', 'redfish', task)));
    expect(state.max).toBe(3);
  });
});
