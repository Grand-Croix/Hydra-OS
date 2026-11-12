import { EventEmitter } from 'node:events';
import { render } from 'ink';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBackQuitKeys } from '../hooks.js';

// Ink only reads keys from a raw-mode TTY, so the fake stdin claims to be one and hands written bytes to read().
class FakeTtyStdin extends EventEmitter {
  isTTY = true;
  private chunks: string[] = [];
  setRawMode() {}
  setEncoding() {}
  ref() {}
  unref() {}
  read(): string | null {
    return this.chunks.shift() ?? null;
  }
  press(bytes: string) {
    this.chunks.push(bytes);
    this.emit('readable');
  }
}

class FakeStdout extends EventEmitter {
  columns = 80;
  rows = 24;
  write() {
    return true;
  }
}

function BackKeys({ onBack }: { onBack: () => void }) {
  useBackQuitKeys(onBack);
  return null;
}

const instances: Array<{ unmount: () => void }> = [];

function mount(onBack: () => void) {
  const stdin = new FakeTtyStdin();
  const stdout = new FakeStdout();
  const instance = render(createElement(BackKeys, { onBack }), {
    stdin: stdin as unknown as NodeJS.ReadStream,
    stdout: stdout as unknown as NodeJS.WriteStream,
    stderr: stdout as unknown as NodeJS.WriteStream,
    debug: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  instances.push(instance);
  return stdin;
}

afterEach(() => {
  instances.splice(0).forEach((i) => i.unmount());
});

describe('useBackQuitKeys', () => {
  it.each([
    ['Backspace as a standard terminal sends it (0x7f)', '\x7f'],
    ['Ctrl+H (0x08)', '\b'],
  ])('goes back on %s', async (_name, bytes) => {
    const onBack = vi.fn();
    const stdin = mount(onBack);
    await vi.waitFor(() => expect(stdin.listenerCount('readable')).toBeGreaterThan(0));

    stdin.press(bytes);

    await vi.waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
  });
});
