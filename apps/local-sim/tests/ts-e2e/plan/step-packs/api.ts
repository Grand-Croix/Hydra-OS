import type { z } from 'zod';

import {
  checkCondition,
  contract,
  CORE_STEP_SPECS,
  evaluateCondition,
  type ExprValues,
  POLL_EXPR_CONTEXTS,
  type ResolvedStep,
  RunSchema,
} from '@repo/local-lab-contract';
import { sleep } from '@repo/utils';

import { CONTROL_CENTER_URL } from '../../control-center';
import { parseDuration } from '../../scenario/timeout';
import { defineStepImpl, HarnessFailure, StepFailure } from './index';

type Args = z.infer<(typeof CORE_STEP_SPECS)['hub.request']['with']>;
type RouteArgs = Pick<Args, 'params' | 'query'>;

function target(step: ResolvedStep, args: RouteArgs): { method: string; path: string } {
  if (!step.request) throw new Error(`${step.step} '${step.id}' reached the child without a resolved route`);
  const path = step.request.path.replace(/:([A-Za-z_]\w*)/g, (_m, name: string) => {
    const value = args.params[name];
    if (value === undefined) throw new Error(`${step.step} '${step.id}': missing path param '${name}'`);
    return encodeURIComponent(String(value));
  });
  const query = new URLSearchParams(Object.entries(args.query).map(([k, v]) => [k, String(v)])).toString();
  return { method: step.request.method, path: query ? `${path}?${query}` : path };
}

function check(step: ResolvedStep, args: Args, status: number, body: unknown): Record<string, unknown> {
  const outputs = { status, body };
  const ok = args.expectStatus === undefined ? status >= 200 && status < 300 : status === args.expectStatus;
  if (!ok) throw new StepFailure(`${step.step} '${step.id}' answered ${status}`, outputs);
  return outputs;
}

function withTarget<A extends RouteArgs>(step: ResolvedStep, args: A): A & { method: string; path: string } {
  return { ...args, ...target(step, args) };
}

async function labCall(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const token = process.env.LAB_API_TOKEN;
  const res = await fetch(`${CONTROL_CENTER_URL}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { 'x-lab-token': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed };
}

export const hubRequestStep = defineStepImpl({
  id: 'hub.request',
  needsDevice: false,
  parseArgs: (raw, step) => withTarget(step, CORE_STEP_SPECS['hub.request'].with.parse(raw)),
  run: async ({ step, args, clients }) => {
    const { hubAdmin } = await clients();
    const res = await hubAdmin.send(args.method, args.path, args.body);
    return check(step, args, res.status, res.body);
  },
});

export const labRequestStep = defineStepImpl({
  id: 'lab.request',
  needsDevice: false,
  parseArgs: (raw, step) => withTarget(step, CORE_STEP_SPECS['lab.request'].with.parse(raw)),
  run: async ({ step, args }) => {
    const res = await labCall(args.method, args.path, args.body);
    return check(step, args, res.status, res.body);
  },
});

function pollHolds(until: string, values: ExprValues): boolean {
  try {
    return evaluateCondition(until, values, POLL_EXPR_CONTEXTS);
  } catch (error) {
    throw new HarnessFailure(error);
  }
}

export const labPollStep = defineStepImpl({
  id: 'lab.poll',
  needsDevice: false,
  parseArgs: (raw, step) => {
    const args = withTarget(step, CORE_STEP_SPECS['lab.poll'].with.parse(raw));
    if (args.method !== 'GET')
      throw new Error(`lab.poll '${step.id}' repeats GET routes only; '${args.route}' is ${args.method}`);
    const problem = checkCondition(args.until, POLL_EXPR_CONTEXTS)[0];
    if (problem) throw new Error(`lab.poll '${step.id}': until '${args.until}' ${problem.message}`);
    return args;
  },
  run: async ({ step, args, values }) => {
    const deadline = Date.now() + parseDuration(args.within);
    const interval = parseDuration(args.interval);
    for (let attempts = 1; ; attempts += 1) {
      const res = await labCall('GET', args.path);
      const outputs = { ...res, attempts };
      const ok = res.status >= 200 && res.status < 300;
      if (ok && pollHolds(args.until, { ...values, body: res.body, now: Date.now() })) return outputs;
      if (Date.now() >= deadline)
        throw new StepFailure(`lab.poll '${step.id}': '${args.until}' did not hold within ${args.within}`, outputs);
      await sleep(interval);
    }
  },
});

const RunStateSchema = RunSchema.pick({ runId: true, status: true, exitCode: true });

export const labWaitRunStep = defineStepImpl({
  id: 'lab.wait-run',
  needsDevice: false,
  parseArgs: (raw) => CORE_STEP_SPECS['lab.wait-run'].with.parse(raw),
  run: async ({ step, args }) => {
    const path = contract.getRun.path.replace(':runId', encodeURIComponent(args.runId));
    const deadline = Date.now() + parseDuration(args.within);
    const interval = parseDuration(args.interval);
    for (;;) {
      const res = await labCall('GET', path);
      if (res.status !== 200)
        throw new StepFailure(`lab.wait-run '${step.id}': getRun answered ${res.status}`, { ...res });
      const outputs = RunStateSchema.parse(res.body);
      if (outputs.status === 'passed') return outputs;
      if (outputs.status !== 'running')
        throw new StepFailure(`lab.wait-run '${step.id}': run '${args.runId}' ended ${outputs.status}`, outputs);
      if (Date.now() >= deadline)
        throw new StepFailure(
          `lab.wait-run '${step.id}': run '${args.runId}' is still running after ${args.within}`,
          outputs,
        );
      await sleep(interval);
    }
  },
});
