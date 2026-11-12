// Proves the shared withSpinner (the admin CLI's spinner) leaves the animation off on a
// TTY reporting zero columns, where ora's line-clear loop would never terminate.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withSpinner } from '../index.js';

const CLEAR_LINE_LIMIT = 1000;

function stubProperty(target: object, key: string, value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  return () => {
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  };
}

let restores: (() => void)[] = [];
let clearLineCalls = 0;
let written = '';

function useTerminal(columns: number): void {
  clearLineCalls = 0;
  written = '';
  restores = [
    stubProperty(process.stdin, 'isTTY', false),
    stubProperty(process.stderr, 'isTTY', true),
    stubProperty(process.stderr, 'columns', columns),
    stubProperty(process.stderr, 'cursorTo', () => true),
    stubProperty(process.stderr, 'moveCursor', () => true),
    stubProperty(process.stderr, 'write', (chunk: string) => {
      written += chunk;
      return true;
    }),
    stubProperty(process.stderr, 'clearLine', () => {
      clearLineCalls += 1;
      if (clearLineCalls > CLEAR_LINE_LIMIT) {
        throw new Error(`spinner cleared more than ${CLEAR_LINE_LIMIT} lines`);
      }
      return true;
    }),
  ];
  vi.stubEnv('TERM', 'xterm-256color');
  vi.stubEnv('CI', undefined);
}

describe('withSpinner', () => {
  afterEach(() => {
    for (const restore of restores.reverse()) restore();
    restores = [];
    vi.unstubAllEnvs();
  });

  it('prints a static line and never clears a line on a zero-column tty', async () => {
    useTerminal(0);

    await expect(withSpinner('Loading servers...', () => Promise.resolve('ok'))).resolves.toBe('ok');

    expect(clearLineCalls).toBe(0);
    expect(written).toContain('- Loading servers...');
  });

  it('still animates on a terminal that reports a width', async () => {
    useTerminal(80);

    await expect(withSpinner('Loading servers...', () => Promise.resolve('ok'))).resolves.toBe('ok');

    expect(clearLineCalls).toBeGreaterThan(0);
  });
});
