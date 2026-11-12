import { PreconditionFailedException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { NULL_OP_LEASE_GATE } from '../../runner/op-lease-gate';
import { NULL_RUN_SINK } from '../../runner/run-sink';
import { RunnerService } from '../../runner/runner.service';
import { assertRunAllowed } from '../stack-run-policy';
import { STACK_OPS, StackService, type StackOpDef } from '../stack.service';

const opById = (id: string): StackOpDef => {
  const op = STACK_OPS.find((o) => o.id === id);
  if (!op) throw new Error(`no stack op ${id}`);
  return op;
};

const thrownBy = (fn: () => void): unknown => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return null;
};

const DESTRUCTIVE = STACK_OPS.filter((o) => o.destructive).map((o) => o.id);
const NON_DESTRUCTIVE = STACK_OPS.filter((o) => !o.destructive).map((o) => o.id);

function serviceWith(preflight: { ok: true } | { ok: false; reason: string }) {
  const runner = new RunnerService(NULL_RUN_SINK);
  const sudo = { preflight: vi.fn(() => Promise.resolve(preflight)) };
  const none = {} as never;
  const svc = new StackService(runner, none, none, none, none, none, none, none, none, sudo as never, none, none, none, NULL_OP_LEASE_GATE);
  return { svc, runner, sudo };
}

describe('assertRunAllowed', () => {
  it('refuses fleet-rebuild without confirmDestructive with a 412 that names the flag', () => {
    const refusal = thrownBy(() => assertRunAllowed(opById('fleet-rebuild'), {}));

    expect(refusal).toBeInstanceOf(PreconditionFailedException);
    expect(refusal instanceof PreconditionFailedException && refusal.getStatus()).toBe(412);
    expect(refusal instanceof Error && refusal.message).toMatch(/confirmDestructive/);
  });

  it('treats an explicit false as unconfirmed', () => {
    expect(() => assertRunAllowed(opById('fleet-rebuild'), { confirmDestructive: false })).toThrow(
      PreconditionFailedException,
    );
  });

  it('lets fleet-rebuild through once confirmed', () => {
    expect(() => assertRunAllowed(opById('fleet-rebuild'), { confirmDestructive: true })).not.toThrow();
  });

  it('ignores the flag on fleet-apply, which the catalog does not call destructive', () => {
    expect(() => assertRunAllowed(opById('fleet-apply'), {})).not.toThrow();
    expect(() => assertRunAllowed(opById('fleet-apply'), { confirmDestructive: true })).not.toThrow();
  });

  it.each(DESTRUCTIVE)('refuses %s unconfirmed', (id) => {
    expect(() => assertRunAllowed(opById(id), {})).toThrow(PreconditionFailedException);
  });

  it.each(NON_DESTRUCTIVE)('lets %s through unconfirmed', (id) => {
    expect(() => assertRunAllowed(opById(id), {})).not.toThrow();
  });
});

describe('StackService.startRun refusals', () => {
  it('refuses an unconfirmed destructive op before minting a run or probing sudo', async () => {
    const { svc, runner, sudo } = serviceWith({ ok: true });

    await expect(svc.startRun('fleet-rebuild')).rejects.toBeInstanceOf(PreconditionFailedException);

    expect(runner.list()).toEqual([]);
    expect(sudo.preflight).not.toHaveBeenCalled();
  });

  it('answers 503 on a failed sudo preflight and still records the run with exit 1', async () => {
    const { svc, runner } = serviceWith({ ok: false, reason: 'sudo -n is unavailable' });

    const refusal = await svc.startRun('fleet-up').then(
      () => null,
      (error: unknown) => error,
    );

    expect(refusal).toBeInstanceOf(ServiceUnavailableException);
    expect(refusal instanceof Error && refusal.message).toBe('sudo -n is unavailable');
    const [run] = runner.list('stack');
    expect(run).toMatchObject({ opId: 'fleet-up', status: 'failed', exitCode: 1 });
    expect(runner.getRun(run.runId)?.lines.join('')).toContain('[preflight] sudo -n is unavailable');
  });

  it('gates a confirmed destructive op on the sudo preflight too', async () => {
    const { svc, runner } = serviceWith({ ok: false, reason: 'no sudo' });

    await expect(svc.startRun('fleet-rebuild', { confirmDestructive: true })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    expect(runner.list('stack')).toHaveLength(1);
  });
});
