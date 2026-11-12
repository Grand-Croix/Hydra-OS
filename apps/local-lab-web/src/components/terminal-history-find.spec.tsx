// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real xterm and search addon, unlike terminal.spec.tsx: the find box's highlights are decorations,
// which xterm refuses unless the terminal opts in to its proposed API.
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));
vi.mock('@/components/console', () => ({ ConsoleControls: () => null }));
const LOG = {
  data: {
    status: 200,
    body: { content: 'boot ok\r\nFinished D-Bus\r\nFinished udev\r\n', bytes: 40, truncated: false },
  },
  isError: false,
  isPending: false,
  error: null,
};
vi.mock('@/lib/api', () => ({ tsr: { getMachineConsoleLog: { useQuery: () => LOG } } }));

import { HistoryConsole } from './terminal';

describe('HistoryConsole find box', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {} }));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('names the console find box and its match buttons', () => {
    render(<HistoryConsole node="vm-1" />);

    expect(screen.getByRole('textbox', { name: 'Find in console output' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous match' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next match' })).toBeTruthy();
  });

  it('counts the matches of a term that is in the log and steps through them', async () => {
    const { container } = render(<HistoryConsole node="vm-1" />);
    // xterm parses writes on a timer; typing before then would search an empty buffer.
    await waitFor(() => expect(container.querySelector('.xterm-rows')?.textContent).toContain('Finished udev'));
    const box = screen.getByPlaceholderText('find…');

    fireEvent.change(box, { target: { value: 'Finished' } });
    expect(screen.getByText('1/2')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getByText('2/2')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(screen.getByText('1/2')).toBeTruthy();
  });
});
