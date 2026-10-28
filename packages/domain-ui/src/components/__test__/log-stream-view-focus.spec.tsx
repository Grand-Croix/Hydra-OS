import type { JobLogEntry } from '@repo/api-client';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@repo/ui/components/select', () => ({
  Select: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
}));

import { LogStreamView, logTimestampMs, type LogFocus } from '../log-stream-view';

const at = (seconds: number) => Date.UTC(2026, 9, 3, 12, 0, seconds);

const entry = (id: string, seconds: number, message: string): JobLogEntry => ({
  id,
  timestamp: new Date(at(seconds)).toISOString(),
  logLevel: 'info',
  message,
  appName: 'bridge-api',
  appClassName: '',
});

const ENTRIES = [entry('a', 1, 'power off sent'), entry('b', 5, 'dhcp offer seen'), entry('c', 9, 'chain fetched')];

const focus = (over: Partial<LogFocus> = {}): LogFocus => ({
  label: 'Wait for a DHCP request',
  windows: [{ fromMs: at(4), toMs: at(6) }],
  live: false,
  onClear: vi.fn(),
  ...over,
});

function logView(props: { focus?: LogFocus; linkHint?: string } = {}) {
  return (
    <LogStreamView
      tail={{ entries: ENTRIES, hasMore: false, isFetchingMore: false, loadMore: vi.fn(), isTailing: false }}
      ariaLabel="Job log output"
      emptyMessage="No log"
      waitingMessage="Waiting"
      {...props}
    />
  );
}

function renderLog(props: { focus?: LogFocus; linkHint?: string } = {}) {
  return render(logView(props));
}

const clientRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');

function setLogShown(shown: boolean) {
  Object.defineProperty(Element.prototype, 'getClientRects', { configurable: true, value: () => (shown ? [{}] : []) });
}

function stubScroll(shown = true) {
  const scrollIntoView = vi.fn();
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: Element) {
    return DOMRect.fromRect(
      this.getAttribute('data-linked') === 'true' ? { y: 400, height: 20 } : { y: 100, height: 0 },
    );
  });
  setLogShown(shown);
  return scrollIntoView;
}

const resizeCallbacks: Array<() => void> = [];

class CapturingResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    resizeCallbacks.push(() => callback([], this));
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  if (clientRects !== undefined) Object.defineProperty(Element.prototype, 'getClientRects', clientRects);
  resizeCallbacks.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LogStreamView linked lines', () => {
  it('gives every row an id and marks the lines inside the linked step', () => {
    const { container } = renderLog({ focus: focus() });
    expect([...container.querySelectorAll('[data-entry-id]')].map((row) => row.getAttribute('data-entry-id'))).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(
      [...container.querySelectorAll('[data-linked="true"]')].map((row) => row.getAttribute('data-entry-id')),
    ).toEqual(['b']);
    expect(container.querySelector('[data-entry-id="b"]')).toHaveClass('bg-status-info/10');
  });

  it('shows only the linked lines in filter mode', () => {
    renderLog({ focus: focus() });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(screen.getByText('dhcp offer seen')).toBeInTheDocument();
    expect(screen.queryByText('power off sent')).not.toBeInTheDocument();
  });

  it('names the linked step and clears the link', () => {
    const onClear = vi.fn();
    renderLog({ focus: focus({ onClear }) });
    expect(screen.getByText('Wait for a DHCP request')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all lines' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('scrolls to a finished step and stops following the tail', () => {
    const scrollIntoView = stubScroll();
    renderLog({ focus: focus() });
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByRole('log').scrollTop).toBe(310);
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeInTheDocument();
  });

  it('waits until a hidden log is shown before it scrolls to a finished step', () => {
    vi.stubGlobal('ResizeObserver', CapturingResizeObserver);
    const scrollIntoView = stubScroll(false);
    renderLog({ focus: focus() });
    expect(screen.getByRole('log').scrollTop).toBe(0);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).not.toBeInTheDocument();
    setLogShown(true);
    act(() => {
      for (const callback of resizeCallbacks) callback();
    });
    expect(screen.getByRole('log').scrollTop).toBe(310);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeInTheDocument();
  });

  it('scrolls again when a cleared link is set again', () => {
    const scrollIntoView = stubScroll();
    const { rerender } = render(logView({ focus: focus() }));
    rerender(logView());
    rerender(logView({ focus: focus() }));
    expect(screen.getByRole('log').scrollTop).toBe(620);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('keeps following the tail for a live step', () => {
    const scrollIntoView = stubScroll();
    renderLog({ focus: focus({ live: true }) });
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByRole('log').scrollTop).toBe(0);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).not.toBeInTheDocument();
  });

  it('hints how to link lines while nothing is linked', () => {
    renderLog({ linkHint: 'Select a step to link its lines' });
    expect(screen.getByText('Select a step to link its lines')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Link mode' })).not.toBeInTheDocument();
  });
});

describe('logTimestampMs', () => {
  it('reads a timestamp with no zone designator as UTC', () => {
    expect(logTimestampMs('2026-10-03T12:00:05.123456')).toBe(at(5) + 123);
    expect(logTimestampMs('2026-10-03T12:00:05')).toBe(at(5));
  });

  it('parses a timestamp with a zone designator as given', () => {
    expect(logTimestampMs('2026-10-03T12:00:05.000Z')).toBe(at(5));
    expect(logTimestampMs('2026-10-03T07:00:05-05:00')).toBe(at(5));
    expect(logTimestampMs('2026-10-03T14:00:05+02:00')).toBe(at(5));
  });

  it('links and shows a zone-less serial line at its UTC time', () => {
    const { container } = render(
      <LogStreamView
        tail={{
          entries: [
            { ...entry('a', 5, 'dhcp offer seen'), timestamp: '2026-10-03T12:00:05.000000' },
            { ...entry('b', 5, 'chain fetched') },
            { ...entry('c', 9, 'login prompt'), timestamp: '2026-10-03T12:00:09' },
          ],
          hasMore: false,
          isFetchingMore: false,
          loadMore: vi.fn(),
          isTailing: false,
        }}
        ariaLabel="Serial console output"
        emptyMessage="No log"
        waitingMessage="Waiting"
        focus={focus()}
      />,
    );
    expect(
      [...container.querySelectorAll('[data-linked="true"]')].map((row) => row.getAttribute('data-entry-id')),
    ).toEqual(['a', 'b']);
    const shown = [...container.querySelectorAll('time')].map((time) => time.textContent);
    expect(shown[0]).toBe(shown[1]);
  });
});
