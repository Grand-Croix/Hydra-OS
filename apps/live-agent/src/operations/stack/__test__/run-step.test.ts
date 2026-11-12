import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../exec', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../exec')>();
  return { ...actual, run: vi.fn(actual.run) };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    writeFile: vi.fn(actual.writeFile),
    mkdir: vi.fn(actual.mkdir),
    rm: vi.fn(actual.rm),
  };
});

import { deviceCatalog, type OperationInput, type StepResult, type WorkResponse } from '@repo/bridge-agent-protocol';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dispatch } from '@repo/agent-runtime';
import { clearOperationsForTests, deviceOperations, getHandler, type HandlerContext } from '../../../dispatch/registry';
import { CommandAborted, run } from '../../../exec';
import { setLevel, setLogSink, type BufferedEntry } from '../../../logger';
import { registerCoreOperations } from '../../index';
import { _configureStackForTesting, _resetStackForTesting, registerStackOperations } from '../run-step';

const runMock = vi.mocked(run);
const writeFileMock = vi.mocked(writeFile);
const mkdirMock = vi.mocked(mkdir);

type Input = OperationInput<'stack.runStep'>;

let runRoot: string;

function makeCtx(work_id: string, signal: AbortSignal = new AbortController().signal): HandlerContext {
  return {
    work_id,
    job_id: 'job',
    signal,
    resultDelivered: Promise.resolve(),
    reportProgress: () => undefined,
    emit: async () => undefined,
  };
}

function liveInput(step: Partial<Input['step']> = {}, extra: Partial<Input> = {}): Input {
  return {
    mode: 'live',
    timeout_s: 30,
    step: {
      dispatch_id: 'd-1',
      stack: 'rke2',
      role: 'server',
      step: 'write-config',
      host_id: 'h-1',
      executor: 'bash',
      scope: 'PER_HOST',
      command: 'exit 0',
      inputs: [],
      outputs: [],
      teardown: false,
      context: {},
      ...step,
    },
    ...extra,
  };
}

async function runStep(input: Input, ctx: HandlerContext = makeCtx(`w-${Math.random()}`)): Promise<StepResult> {
  const reg = getHandler('stack.runStep');
  if (!reg) throw new Error('stack.runStep not registered');
  const out = await reg.handler(reg.input.parse(input), ctx);
  return reg.output.parse(out);
}

function sha(workId: string): string {
  return createHash('sha256').update(workId).digest('hex');
}

beforeEach(async () => {
  runRoot = await mkdtemp(join(tmpdir(), 'stack-run-'));
  clearOperationsForTests();
  _resetStackForTesting();
  _configureStackForTesting({ runRoot });
  registerStackOperations({ deviceId: 'dev-1', stacksEnabled: true });
  runMock.mockClear();
  writeFileMock.mockClear();
  mkdirMock.mockClear();
});

afterEach(async () => {
  setLogSink(null);
  setLevel('info');
  await rm(runRoot, { recursive: true, force: true });
});

describe('stack.runStep gate', () => {
  async function dispatchOnce(): Promise<WorkResponse> {
    const sent: WorkResponse[] = [];
    await dispatch(
      { type: 'work.request', work_id: 'w-gate', operation: 'stack.runStep', input: liveInput() },
      async (msg) => {
        if (msg.type === 'work.response') sent.push(msg);
      },
      { registry: deviceOperations },
    );
    const response = sent[0];
    if (!response) throw new Error('no response');
    return response;
  }

  it('answers STACKS_DISABLED before any exec or filesystem call when disabled', async () => {
    clearOperationsForTests();
    registerStackOperations({ deviceId: 'dev-1', stacksEnabled: false });
    const response = await dispatchOnce();
    expect(response.status).toBe('failure');
    expect(response.error?.code).toBe('STACKS_DISABLED');
    expect(runMock).not.toHaveBeenCalled();
    expect(writeFileMock).not.toHaveBeenCalled();
    expect(mkdirMock).not.toHaveBeenCalled();
  });

  it('answers UNKNOWN_OPERATION when the op is not registered', async () => {
    clearOperationsForTests();
    const response = await dispatchOnce();
    expect(response.error?.code).toBe('UNKNOWN_OPERATION');
  });

  it('registers exactly stack.runStep on top of the core operation set', () => {
    clearOperationsForTests();
    registerCoreOperations({ agentVersion: 't', collectionSnapshotDir: runRoot, deviceId: 'd', stacksEnabled: false });
    expect(Object.keys(deviceCatalog).filter((name) => !getHandler(name))).toEqual([]);
    expect(Object.keys(deviceCatalog).filter((name) => name.startsWith('stack.'))).toEqual(['stack.runStep']);
  });
});

describe('stack.runStep live mode', () => {
  it('reports raw exit codes', async () => {
    for (const code of [0, 75, 255]) {
      const result = await runStep(liveInput({ command: `exit ${code}` }));
      expect(result).toMatchObject({ outcome: 'exited', exit_code: code });
      expect(result.reason).toBeUndefined();
    }
  });

  it('builds the environment from scratch with inputs, context and agent keys', async () => {
    vi.stubEnv('STACK_TEST_LEAK', 'leaked');
    try {
      const result = await runStep(
        liveInput({
          command: 'env > "$BROKKR_OUTPUTS_DIR/env"',
          inputs: [{ name: 'server-url', secret: false, value: 'https://10.0.0.1:9345' }],
          context: { BROKKR_CLUSTER: 'c-1', BROKKR_STEP: 'spoofed' },
          outputs: [{ name: 'env', path: 'env' }],
        }),
      );
      const env = result.outputs['env'] ?? '';
      expect(env).toContain('BROKKR_INPUT_SERVER_URL=https://10.0.0.1:9345');
      expect(env).toContain('BROKKR_CLUSTER=c-1');
      expect(env).toContain('BROKKR_STEP=write-config');
      expect(env).not.toContain('spoofed');
      expect(env).toContain('BROKKR_DEVICE_ID=dev-1');
      expect(env).toContain('BROKKR_MODE=live');
      expect(env).toContain('BROKKR_TEARDOWN=false');
      expect(env).toContain('PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin');
      expect(env).not.toContain('STACK_TEST_LEAK');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('writes input files 0600 and a tfvars file', async () => {
    const result = await runStep(
      liveInput({
        command: [
          'ls -l "$BROKKR_INPUTS_DIR/token" | cut -c1-10 > "$BROKKR_OUTPUTS_DIR/mode"',
          'cat "$BROKKR_INPUTS_DIR/peers" > "$BROKKR_OUTPUTS_DIR/peers"',
          'cat "$BROKKR_WORKDIR/terraform.tfvars.json" > "$BROKKR_OUTPUTS_DIR/tfvars"',
        ].join('\n'),
        inputs: [
          { name: 'token', secret: false, value: 'abc' },
          { name: 'peers', secret: false, value: [{ rental_id: 'r', name: 'n1', value: '10.0.0.2' }] },
        ],
        outputs: [
          { name: 'mode', path: 'mode' },
          { name: 'peers', path: 'peers' },
          { name: 'tfvars', path: 'tfvars' },
        ],
      }),
    );
    expect(result.outputs['mode']?.trim()).toBe('-rw-------');
    expect(JSON.parse(result.outputs['peers'] ?? '')).toEqual([{ rental_id: 'r', name: 'n1', value: '10.0.0.2' }]);
    expect(JSON.parse(result.outputs['tfvars'] ?? '')).toEqual({
      token: 'abc',
      peers: [{ rental_id: 'r', name: 'n1', value: '10.0.0.2' }],
    });
  });

  it('runs a files payload through entrypoint.sh', async () => {
    const b64 = (s: string) => Buffer.from(s).toString('base64');
    const result = await runStep(
      liveInput({
        command: undefined,
        files: [
          { path: 'entrypoint.sh', content_base64: b64('. "$(dirname "$0")/lib/helper.sh"\nhelper'), executable: true },
          { path: 'lib/helper.sh', content_base64: b64('helper() { echo hi > "$BROKKR_OUTPUTS_DIR/o"; }'), executable: false },
        ],
        outputs: [{ name: 'o', path: 'o' }],
      }),
    );
    expect(result).toMatchObject({ outcome: 'exited', exit_code: 0, outputs: { o: 'hi\n' } });
  });

  it('maps a timeout to exited/124/timeout', async () => {
    const result = await runStep(liveInput({ command: 'sleep 5' }, { timeout_s: 1 }));
    expect(result).toMatchObject({ outcome: 'exited', exit_code: 124, reason: 'timeout' });
  });

  it('maps an output flood to output_overflow', async () => {
    const result = await runStep(liveInput({ command: "head -c 5000000 /dev/zero | tr '\\0' x" }));
    expect(result).toMatchObject({ outcome: 'exited', exit_code: -1, reason: 'output_overflow' });
  });

  it('rejects outputs that escape the outputs dir and reports missing ones', async () => {
    const result = await runStep(
      liveInput({
        command: 'ln -s /etc/hosts "$BROKKR_OUTPUTS_DIR/escape"',
        outputs: [
          { name: 'escape', path: 'escape' },
          { name: 'absent', path: 'absent' },
        ],
      }),
    );
    expect(result.outputs).toEqual({});
    expect(result.warnings).toEqual(expect.arrayContaining(['output_escape:escape', 'output_missing:absent']));
    expect(result.exit_code).toBe(0);
  });

  it('includes log_tail without secret inputs and omits it with any secret input', async () => {
    const plain = await runStep(liveInput({ command: 'echo visible' }));
    expect(plain.log_tail).toContain('visible');
    const secret = await runStep(
      liveInput({ command: 'echo visible', inputs: [{ name: 'token', secret: true, value: 'k' }] }),
    );
    expect(secret.log_tail).toBeUndefined();
  });

  it('removes the workdir after the run', async () => {
    const workId = 'w-cleanup';
    await runStep(liveInput(), makeCtx(workId));
    expect(existsSync(join(runRoot, 'brokkr-stack', sha(workId)))).toBe(false);
    expect((await readFile(join(runRoot, 'brokkr-stack-markers', sha(workId)), 'utf-8')).trim()).toBe('finished');
  });
});

describe('stack.runStep secrets', () => {
  const SECRET = 'K10-super-secret-token-value';

  async function assertNoLeak(command: string, timeout_s: number) {
    const captured: BufferedEntry[] = [];
    setLevel('trace');
    setLogSink((e) => captured.push(e));
    const result = await runStep(
      liveInput({ command, inputs: [{ name: 'token', secret: true, value: SECRET }] }, { timeout_s }),
    );
    const call = runMock.mock.calls.find(([cmd]) => cmd === '/bin/bash');
    expect(JSON.stringify(call?.[1])).not.toContain(SECRET);
    expect(call?.[2]?.env?.['BROKKR_INPUT_TOKEN']).toBe(SECRET);
    expect(JSON.stringify(captured)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain(SECRET);
    return result;
  }

  it('never puts a secret in argv or any log line on timeout', async () => {
    const result = await assertNoLeak('echo "$BROKKR_INPUT_TOKEN"; echo "$BROKKR_INPUT_TOKEN" >&2; sleep 5', 1);
    expect(result).toMatchObject({ exit_code: 124, reason: 'timeout' });
  });

  it('never puts a secret in argv or any log line on a nonzero exit', async () => {
    const result = await assertNoLeak('echo "$BROKKR_INPUT_TOKEN"; echo "$BROKKR_INPUT_TOKEN" >&2; exit 3', 30);
    expect(result).toMatchObject({ exit_code: 3 });
  });

  it('never puts a secret in the dispatcher failure details', async () => {
    const sent: WorkResponse[] = [];
    await dispatch(
      {
        type: 'work.request',
        work_id: 'w-secret-dispatch',
        operation: 'stack.runStep',
        input: liveInput({
          command: 'echo "$BROKKR_INPUT_TOKEN" >&2; exit 9',
          inputs: [{ name: 'token', secret: true, value: SECRET }],
        }),
      },
      async (msg) => {
        if (msg.type === 'work.response') sent.push(msg);
      },
      { registry: deviceOperations },
    );
    expect(sent[0]?.status).toBe('success');
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });
});

describe('stack.runStep dedupe', () => {
  const bashSpawns = () => runMock.mock.calls.filter(([cmd]) => cmd === '/bin/bash').length;

  it('joins a concurrent duplicate and serves the completed cache afterwards', async () => {
    const ctx = makeCtx('w-dup');
    const [a, b] = await Promise.all([
      runStep(liveInput({ command: 'sleep 0.2; exit 7' }), ctx),
      runStep(liveInput({ command: 'sleep 0.2; exit 7' }), ctx),
    ]);
    expect(a.exit_code).toBe(7);
    expect(b.exit_code).toBe(7);
    expect(bashSpawns()).toBe(1);
    const c = await runStep(liveInput({ command: 'exit 7' }), ctx);
    expect(c.exit_code).toBe(7);
    expect(bashSpawns()).toBe(1);
  });

  it('answers interrupted without spawning when a marker exists but memory does not', async () => {
    const workId = 'w-restarted';
    await mkdir(join(runRoot, 'brokkr-stack-markers'), { recursive: true });
    for (const state of ['started', 'finished']) {
      await writeFile(join(runRoot, 'brokkr-stack-markers', sha(workId)), state);
      const result = await runStep(liveInput(), makeCtx(workId));
      expect(result).toMatchObject({ outcome: 'setup_failed', reason: 'interrupted' });
    }
    expect(bashSpawns()).toBe(0);
  });

  it('does not let a re-dispatch join a run that is already aborting', async () => {
    const workId = 'w-rejoin';
    const ac = new AbortController();
    const doomed = runStep(liveInput({ command: 'sleep 5' }), makeCtx(workId, ac.signal));
    await new Promise((r) => setTimeout(r, 200));
    ac.abort();
    const redispatch = runStep(liveInput({ command: 'exit 0' }), makeCtx(workId));
    await expect(doomed).rejects.toBeInstanceOf(CommandAborted);
    expect(await redispatch).toMatchObject({ outcome: 'exited', exit_code: 0 });
    expect(bashSpawns()).toBe(2);
  });

  it('kills the payload on abort, caches nothing, marks aborted and re-runs on re-dispatch', async () => {
    const workId = 'w-abort';
    const ac = new AbortController();
    const pending = runStep(liveInput({ command: 'sleep 5' }), makeCtx(workId, ac.signal));
    setTimeout(() => ac.abort(), 200);
    await expect(pending).rejects.toBeInstanceOf(CommandAborted);
    expect((await readFile(join(runRoot, 'brokkr-stack-markers', sha(workId)), 'utf-8')).trim()).toBe('aborted');
    expect(existsSync(join(runRoot, 'brokkr-stack', sha(workId)))).toBe(false);

    const rerun = await runStep(liveInput({ command: 'exit 0' }), makeCtx(workId));
    expect(rerun.exit_code).toBe(0);
    expect(bashSpawns()).toBe(2);
  });
});
