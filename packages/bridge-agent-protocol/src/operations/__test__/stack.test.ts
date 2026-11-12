import { describe, expect, it } from 'vitest';

import { operations } from '../index.js';
import { STACK_MAX_FILES, STACK_MAX_FILES_DECODED_BYTES, STACK_MAX_INPUTS, StepResult } from '../stack.js';

const input = operations['stack.runStep'].input;

function step(overrides: Record<string, unknown> = {}) {
  return {
    dispatch_id: 'd-1',
    stack: 'rke2',
    role: 'server',
    step: 'write-config',
    host_id: 'h-1',
    executor: 'bash',
    scope: 'PER_HOST',
    command: 'echo ok',
    inputs: [],
    outputs: [],
    context: {},
    ...overrides,
  };
}

function req(overrides: Record<string, unknown> = {}, stepOverrides: Record<string, unknown> = {}) {
  return { mode: 'chroot', target_path: '/target', step: step(stepOverrides), ...overrides };
}

const ok = (v: unknown) => input.safeParse(v).success;

describe('stack.runStep input', () => {
  it('accepts a minimal chroot command step and applies defaults', () => {
    const parsed = input.parse(req());
    expect(parsed.timeout_s).toBe(120);
    expect(parsed.step.teardown).toBe(false);
  });

  it('accepts a live step without target_path', () => {
    expect(ok(req({ mode: 'live', target_path: undefined }))).toBe(true);
  });

  it('rejects chroot without target_path', () => {
    expect(ok(req({ target_path: undefined }))).toBe(false);
  });

  it('rejects a target_path outside /target or /mnt', () => {
    expect(ok(req({ target_path: '/etc' }))).toBe(false);
    expect(ok(req({ target_path: '/target/../etc' }))).toBe(false);
  });

  it('rejects any executor other than bash', () => {
    for (const executor of ['python', 'docker', 'ansible']) {
      expect(ok(req({}, { executor }))).toBe(false);
    }
  });

  it('rejects scopes other than PER_HOST', () => {
    expect(ok(req({}, { scope: 'PER_ROLE' }))).toBe(false);
  });

  it('requires exactly one of command or files', () => {
    expect(ok(req({}, { command: undefined }))).toBe(false);
    expect(
      ok(req({}, { files: [{ path: 'entrypoint.sh', content_base64: 'ZWNobyBvaw==' }] })),
    ).toBe(false);
    expect(
      ok(req({}, { command: undefined, files: [{ path: 'entrypoint.sh', content_base64: 'ZWNobyBvaw==' }] })),
    ).toBe(true);
  });

  it('requires entrypoint.sh among files', () => {
    expect(ok(req({}, { command: undefined, files: [{ path: 'run.sh', content_base64: 'eA==' }] }))).toBe(false);
  });

  it('rejects path without files', () => {
    expect(ok(req({}, { path: 'rke2/server' }))).toBe(false);
    expect(
      ok(
        req({}, { command: undefined, path: 'rke2/server', files: [{ path: 'entrypoint.sh', content_base64: 'eA==' }] }),
      ),
    ).toBe(true);
  });

  it('rejects absolute, traversing, empty-segment and NUL file and output paths', () => {
    for (const path of ['/etc/passwd', '../x', 'a/../b', 'a//b', './a', 'a\0b', '']) {
      expect(ok(req({}, { command: undefined, files: [{ path: 'entrypoint.sh', content_base64: 'eA==' }, { path, content_base64: 'eA==' }] }))).toBe(false);
      expect(ok(req({}, { outputs: [{ name: 'o', path }] }))).toBe(false);
    }
  });

  it('rejects a secret input with a topology value', () => {
    expect(
      ok(req({}, { inputs: [{ name: 'peers', secret: true, value: [{ rental_id: 'r', name: 'n', value: 'v' }] }] })),
    ).toBe(false);
    expect(
      ok(req({}, { inputs: [{ name: 'peers', secret: false, value: [{ rental_id: 'r', name: 'n', value: 'v' }] }] })),
    ).toBe(true);
  });

  it('rejects invalid input names, dispatch ids and context keys', () => {
    expect(ok(req({}, { inputs: [{ name: '1bad', secret: false, value: 'x' }] }))).toBe(false);
    expect(ok(req({}, { dispatch_id: 'bad id' }))).toBe(false);
    expect(ok(req({}, { context: { HOME: '/x' } }))).toBe(false);
    expect(ok(req({}, { context: { BROKKR_CLUSTER: 'c' } }))).toBe(true);
  });

  it('reserves the BROKKR_INPUT_ prefix for inputs so context cannot shadow an input env var', () => {
    expect(
      ok(req({}, { inputs: [{ name: 'token', secret: false, value: 'real' }], context: { BROKKR_INPUT_TOKEN: 'shadow' } })),
    ).toBe(false);
    expect(ok(req({}, { context: { BROKKR_INPUT_UNRELATED: 'x' } }))).toBe(false);
  });

  it('rejects input names that collide as env keys and duplicate output names', () => {
    expect(
      ok(
        req({}, {
          inputs: [
            { name: 'a.b', secret: false, value: '1' },
            { name: 'a_b', secret: false, value: '2' },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      ok(
        req({}, {
          outputs: [
            { name: 'o', path: 'x' },
            { name: 'o', path: 'y' },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('caps topology entry strings', () => {
    const value = [{ rental_id: 'r', name: 'n', value: 'v'.repeat(4097) }];
    expect(ok(req({}, { inputs: [{ name: 'peers', secret: false, value }] }))).toBe(false);
  });

  it('enforces timeout_s bounds', () => {
    expect(ok(req({ timeout_s: 0 }))).toBe(false);
    expect(ok(req({ timeout_s: 601 }))).toBe(false);
    expect(ok(req({ timeout_s: 600 }))).toBe(true);
  });

  it('enforces the file count and decoded size caps', () => {
    const files = Array.from({ length: STACK_MAX_FILES + 1 }, (_, i) => ({
      path: i === 0 ? 'entrypoint.sh' : `f${i}`,
      content_base64: 'eA==',
    }));
    expect(ok(req({}, { command: undefined, files }))).toBe(false);

    const chunk = 'A'.repeat(Math.ceil(STACK_MAX_FILES_DECODED_BYTES / 2 / 3) * 4);
    const big = [
      { path: 'entrypoint.sh', content_base64: chunk },
      { path: 'b', content_base64: chunk },
    ];
    expect(ok(req({}, { command: undefined, files: big }))).toBe(false);
  });

  it('enforces the input count cap', () => {
    const inputs = Array.from({ length: STACK_MAX_INPUTS + 1 }, (_, i) => ({ name: `i${i}`, secret: false, value: 'v' }));
    expect(ok(req({}, { inputs }))).toBe(false);
  });

  it('never echoes a secret value in a format error', () => {
    const secret = 'S3CRET-'.repeat(200_000);
    const result = input.safeParse(req({}, { inputs: [{ name: 'token', secret: true, value: secret }] }));
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(JSON.stringify(result.error.format())).not.toContain('S3CRET-');
  });

  it('never echoes oversize file content in a format error', () => {
    const content = 'U0VDUkVU'.repeat(200_000);
    const result = input.safeParse(req({}, { command: undefined, files: [{ path: 'entrypoint.sh', content_base64: content }] }));
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(JSON.stringify(result.error.format())).not.toContain('U0VDUkVU');
  });
});

describe('stack.runStep output', () => {
  it('accepts a raw exit with outputs and defaults warnings', () => {
    const parsed = StepResult.parse({ outcome: 'exited', exit_code: 255, outputs: { a: 'b' } });
    expect(parsed.warnings).toEqual([]);
  });

  it('accepts setup_failed with a reason', () => {
    expect(StepResult.safeParse({ outcome: 'setup_failed', exit_code: -1, outputs: {}, reason: 'interrupted' }).success).toBe(true);
  });

  it('rejects unknown reasons, oversize outputs and oversize log_tail', () => {
    expect(StepResult.safeParse({ outcome: 'exited', exit_code: 0, outputs: {}, reason: 'nope' }).success).toBe(false);
    expect(StepResult.safeParse({ outcome: 'exited', exit_code: 0, outputs: { a: 'x'.repeat(64 * 1024 + 1) } }).success).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`o${i}`, 'x'.repeat(64 * 1024)]));
    expect(StepResult.safeParse({ outcome: 'exited', exit_code: 0, outputs: many }).success).toBe(false);
    expect(StepResult.safeParse({ outcome: 'exited', exit_code: 0, outputs: {}, log_tail: 'x'.repeat(8 * 1024 + 1) }).success).toBe(false);
  });
});
