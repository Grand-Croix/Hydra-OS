import type { JobLogEntry } from '@repo/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

interface FakeTerminal {
  options: unknown;
  lines: string[];
  resets: number;
  resized: Array<[number, number]>;
  disposed: boolean;
}

const { terminals } = vi.hoisted(() => {
  const terminals: FakeTerminal[] = [];
  return { terminals };
});

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    state: FakeTerminal;
    constructor(options: unknown) {
      this.state = { options, lines: [], resets: 0, resized: [], disposed: false };
      terminals.push(this.state);
    }
    loadAddon() {}
    open() {}
    writeln(line: string) {
      this.state.lines.push(line);
    }
    reset() {
      this.state.resets += 1;
      this.state.lines = [];
    }
    resize(cols: number, rows: number) {
      this.state.resized.push([cols, rows]);
    }
    dispose() {
      this.state.disposed = true;
    }
  },
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    proposeDimensions() {
      return { cols: 120, rows: 30 };
    }
  },
}));

vi.mock('@xterm/xterm/css/xterm.css', () => ({}));

import { SerialTerminal } from '../serial-terminal';

const entry = (index: number, message: string): JobLogEntry => ({
  id: String(index),
  timestamp: '2026-10-03T12:00:00.000Z',
  logLevel: 'info',
  message,
  appName: 'bridge-api',
  appClassName: '',
});

describe('SerialTerminal', () => {
  it('writes each captured line once, in order, read-only at the pinned columns', () => {
    const { rerender } = render(<SerialTerminal entries={[entry(0, 'iPXE 1.21.1')]} ariaLabel="Serial console output" columns={80} />);
    rerender(<SerialTerminal entries={[entry(0, 'iPXE 1.21.1'), entry(1, 'ubuntu login:')]} ariaLabel="Serial console output" columns={80} />);
    const terminal = terminals.at(-1);
    expect(terminal?.lines).toEqual(['iPXE 1.21.1', 'ubuntu login:']);
    expect(terminal?.resets).toBe(0);
    expect(terminal?.options).toMatchObject({ cols: 80, disableStdin: true, convertEol: true });
    expect(terminal?.resized).toEqual([[80, 30]]);
  });

  it('starts over when the tail is replaced by a shorter one', () => {
    const { rerender } = render(<SerialTerminal entries={[entry(0, 'a'), entry(1, 'b')]} ariaLabel="Serial console output" columns={80} />);
    rerender(<SerialTerminal entries={[entry(0, 'wipe started')]} ariaLabel="Serial console output" columns={80} />);
    const terminal = terminals.at(-1);
    expect(terminal?.resets).toBe(1);
    expect(terminal?.lines).toEqual(['wipe started']);
  });

  it('starts over when older lines are prepended', () => {
    const { rerender } = render(
      <SerialTerminal entries={[entry(1, 'b'), entry(2, 'c')]} ariaLabel="Serial console output" columns={80} />,
    );
    rerender(
      <SerialTerminal
        entries={[entry(0, 'a'), entry(1, 'b'), entry(2, 'c')]}
        ariaLabel="Serial console output"
        columns={80}
      />,
    );
    const terminal = terminals.at(-1);
    expect(terminal?.resets).toBe(1);
    expect(terminal?.lines).toEqual(['a', 'b', 'c']);
  });

  it('labels its region and disposes the terminal when it unmounts', () => {
    const { unmount } = render(<SerialTerminal entries={[]} ariaLabel="Serial console output" columns={80} />);
    expect(screen.getByRole('log', { name: 'Serial console output' })).toBeInTheDocument();
    unmount();
    expect(terminals.at(-1)?.disposed).toBe(true);
  });
});
