// Proves that computeWidths keeps a noShrink column at its natural width when a table must shrink.
import { describe, expect, it } from 'vitest';
import { computeWidths, type TableColumn } from '../table-renderer.js';

interface Row {
  id: string;
  version: string;
  notes: string;
}

const ROWS: Row[] = [
  { id: 'operator-bridge-requests', version: '0.1.0', notes: 'x'.repeat(150) },
  { id: 'ufm', version: '0.1.0', notes: 'short' },
];

function columns(noShrink: boolean): TableColumn<Row>[] {
  return [
    { header: 'PLUGIN', accessor: (row) => row.id, noShrink },
    { header: 'VERSION', accessor: (row) => row.version },
    { header: 'NOTES', accessor: (row) => row.notes },
  ];
}

function total(widths: number[]): number {
  return widths.reduce((sum, w) => sum + w, 0) + widths.length + 1;
}

describe('computeWidths', () => {
  it('keeps a noShrink column at its longest value and fits the table in 120 columns', () => {
    const widths = computeWidths(columns(true), ROWS, 120);

    expect(widths[0]).toBe('operator-bridge-requests'.length + 2);
    expect(total(widths)).toBe(120);
  });

  it('scales every column when none is noShrink', () => {
    const widths = computeWidths(columns(false), ROWS, 120);

    expect(widths[0]).toBeLessThan('operator-bridge-requests'.length);
    expect(total(widths)).toBe(120);
  });

  it('scales every column when the noShrink columns alone do not fit', () => {
    const widths = computeWidths(columns(true), ROWS, 30);

    expect(widths[0]).toBeLessThan('operator-bridge-requests'.length + 2);
    expect(total(widths)).toBeLessThanOrEqual(30);
  });

  it('leaves a table that fits at its natural widths', () => {
    expect(computeWidths(columns(true), ROWS.slice(1), 120)).toEqual([8, 9, 7]);
  });
});
