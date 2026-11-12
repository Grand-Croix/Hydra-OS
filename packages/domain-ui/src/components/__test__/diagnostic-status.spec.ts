// Pins deriveDiagnosticStatus against the payload shapes a device can report. The `sql` column is
// the admin zone-summary query's rule for the same shape; the rows where the two differ are asserted.
import { describe, expect, it } from 'vitest';

import { deriveDiagnosticStatus, extractDiagnosticErrors } from '../diagnostic-data-view';

type Row = { payload: unknown; ui: 'pass' | 'warn' | 'fail'; sql: 'pass' | 'warn' | 'fail' };

const PAYLOAD_MATRIX: Record<string, Row> = {
  errorsArray: { payload: { errors: ['xid 79'], warnings: [] }, ui: 'fail', sql: 'fail' },
  warningsArray: { payload: { errors: [], warnings: ['ecc'] }, ui: 'warn', sql: 'warn' },
  errorsBeatWarnings: { payload: { errors: ['xid 79'], warnings: ['ecc'] }, ui: 'fail', sql: 'fail' },
  bothEmpty: { payload: { errors: [], warnings: [] }, ui: 'pass', sql: 'pass' },
  nullData: { payload: null, ui: 'pass', sql: 'pass' },
  noKeys: { payload: { temperature: 60 }, ui: 'pass', sql: 'pass' },
  errorsEmptyString: { payload: { errors: '' }, ui: 'pass', sql: 'pass' },
  errorsString: { payload: { errors: 'fan fault' }, ui: 'pass', sql: 'fail' },
  warningsString: { payload: { warnings: 'running hot' }, ui: 'pass', sql: 'warn' },
};

describe('deriveDiagnosticStatus', () => {
  it.each(Object.entries(PAYLOAD_MATRIX))('scores %s as its ui status', (_name, { payload, ui }) => {
    expect(deriveDiagnosticStatus(payload)).toBe(ui);
  });

  it('scores a string-typed errors or warnings payload as pass, which the zone-summary SQL scores higher', () => {
    const divergent = Object.entries(PAYLOAD_MATRIX).filter(([, row]) => row.ui !== row.sql);

    expect(divergent.map(([name]) => name)).toEqual(['errorsString', 'warningsString']);
    for (const [, row] of divergent) expect(deriveDiagnosticStatus(row.payload)).toBe('pass');
  });

  it('never scores a payload worse than the zone-summary SQL does', () => {
    const rank = { pass: 0, warn: 1, fail: 2 };

    for (const row of Object.values(PAYLOAD_MATRIX)) expect(rank[row.ui]).toBeLessThanOrEqual(rank[row.sql]);
  });
});

describe('extractDiagnosticErrors', () => {
  it('lists errors before warnings and stringifies non-string entries', () => {
    expect(extractDiagnosticErrors({ errors: ['xid 79', { code: 13 }], warnings: ['ecc'] })).toEqual([
      'xid 79',
      '{"code":13}',
      'ecc',
    ]);
  });

  it('returns nothing for a non-record payload or array-less keys', () => {
    expect(extractDiagnosticErrors(null)).toEqual([]);
    expect(extractDiagnosticErrors({ errors: 'fan fault' })).toEqual([]);
  });
});
