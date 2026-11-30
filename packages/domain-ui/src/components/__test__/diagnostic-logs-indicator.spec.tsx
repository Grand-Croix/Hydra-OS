import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  CustomerDiagnosticLogsIndicator,
  DiagnosticLogsIndicator,
  openDiagnosticLogs,
  pendingDiagnosticLevel,
} from '../diagnostic-logs-indicator';

const VIEWED = '2026-10-12T21:30:00Z';
const COMPLETED = '2026-10-12T22:00:00Z';

function report(verdictLevel: string, acknowledgedAt: string | null = null, completedAt: string | null = null) {
  return { data: { source: 'brokkr-support', verdict_level: verdictLevel }, acknowledgedAt, completedAt };
}

describe('pendingDiagnosticLevel (admin: support has not looked yet)', () => {
  it('escalates to fail when any unviewed report failed, even alongside warnings', () => {
    expect(pendingDiagnosticLevel([report('warn'), report('fail'), report('ok')])).toBe('fail');
  });

  it('reports warn when the worst unviewed report is a warning', () => {
    expect(pendingDiagnosticLevel([report('ok'), report('warn')])).toBe('warn');
  });

  it('stays dark for healthy reports so a routine check does not page support', () => {
    expect(pendingDiagnosticLevel([report('ok'), report('unknown')])).toBeNull();
  });

  it('stays dark once support has viewed the failing reports', () => {
    expect(pendingDiagnosticLevel([report('fail', VIEWED)])).toBeNull();
  });

  it('ignores platform-collected diagnostics that are not support playbook reports', () => {
    expect(
      pendingDiagnosticLevel([
        { data: { verdict_level: 'fail', errors: ['ecc'] }, acknowledgedAt: null, completedAt: null },
        { data: null, acknowledgedAt: null, completedAt: null },
      ]),
    ).toBeNull();
  });
});

describe('openDiagnosticLogs (customer: sent, then reviewed, until completed)', () => {
  it('is unreviewed while any open report has not been viewed', () => {
    expect(openDiagnosticLogs([report('fail', VIEWED), report('warn')])).toEqual({ level: 'fail', reviewed: false });
  });

  it('stays visible as reviewed after support views it, so the customer knows it was seen', () => {
    expect(openDiagnosticLogs([report('warn', VIEWED)])).toEqual({ level: 'warn', reviewed: true });
  });

  it('disappears for the customer once support marks the logs completed', () => {
    expect(openDiagnosticLogs([report('fail', VIEWED, COMPLETED)])).toBeNull();
  });

  it('comes back when a new report arrives after earlier logs were completed', () => {
    expect(openDiagnosticLogs([report('fail', VIEWED, COMPLETED), report('warn')])).toEqual({
      level: 'warn',
      reviewed: false,
    });
  });
});

describe('indicators', () => {
  afterEach(cleanup);

  it('tells admins a failure was reported, not merely that logs arrived', () => {
    render(<DiagnosticLogsIndicator level="fail" />);

    expect(screen.getByRole('status')).toHaveTextContent('Failure reported');
  });

  it('distinguishes a reported warning from a failure for admins', () => {
    render(<DiagnosticLogsIndicator level="warn" />);

    expect(screen.getByRole('status')).toHaveTextContent('Warning reported');
  });

  it('tells the customer their failure report was sent until support reviews it', () => {
    render(<CustomerDiagnosticLogsIndicator logs={{ level: 'fail', reviewed: false }} />);

    expect(screen.getByRole('status')).toHaveTextContent('Failure report sent');
  });

  it('tells the customer support reviewed the logs, without blinking', () => {
    const { container } = render(<CustomerDiagnosticLogsIndicator logs={{ level: 'fail', reviewed: true }} />);

    expect(screen.getByRole('status')).toHaveTextContent('Reviewed by support');
    expect(container.querySelector('.motion-safe\\:animate-ping')).toBeNull();
  });
});
