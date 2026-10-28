import { describe, expect, it } from 'vitest';

import { cellClass, colClass, COLUMN_COUNT } from '../devices-table';
import { COMMISSION_COLUMNS, type CommissionColumnId } from '../model';

const CELL_CLASSES_BY_ID: Record<CommissionColumnId, string> = {
  bmcMac: 'hidden @3xl:table-cell px-1.5',
  bmcIp: 'px-1.5',
  nicMac: 'hidden @min-[96rem]:table-cell px-1.5',
  serial: 'hidden @min-[96rem]:table-cell px-1.5',
  manufacturer: 'hidden @7xl:table-cell px-1.5',
  capabilities: 'hidden @5xl:table-cell px-1.5',
  credentials: 'hidden @3xl:table-cell px-1.5',
  status: 'px-1.5',
  actions: 'px-1.5 text-right',
};

const COL_CLASSES_BY_ID: Record<CommissionColumnId, string> = {
  bmcMac: 'hidden @3xl:table-column w-40',
  bmcIp: 'w-32',
  nicMac: 'hidden @min-[96rem]:table-column w-36',
  serial: 'hidden @min-[96rem]:table-column w-28',
  manufacturer: 'hidden @7xl:table-column w-32',
  capabilities: 'hidden @5xl:table-column w-36',
  credentials: 'hidden @3xl:table-column w-28',
  status: '',
  actions: 'w-44',
};

function tierPrefix(classes: string): string | null {
  return /(@[^\s:]+):/.exec(classes)?.[1] ?? null;
}

describe('COMMISSION_COLUMNS', () => {
  it('gives every column its own id and lists every id once', () => {
    const ids = COMMISSION_COLUMNS.map((column) => column.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(Object.keys(CELL_CLASSES_BY_ID).sort());
  });

  it('shows only bmc ip, status and actions at every table width', () => {
    const alwaysShown = COMMISSION_COLUMNS.filter((column) => column.minWidth === 0).map((column) => column.id);
    expect(alwaysShown).toEqual(['bmcIp', 'status', 'actions']);
  });

  it('counts the expander column beside the declared ones', () => {
    expect(COLUMN_COUNT).toBe(COMMISSION_COLUMNS.length + 1);
  });
});

describe('cellClass', () => {
  it('returns each column its own classes by id', () => {
    for (const column of COMMISSION_COLUMNS) {
      expect(cellClass(column.id)).toBe(CELL_CLASSES_BY_ID[column.id]);
    }
  });

  it('appends the cell classes after the column classes', () => {
    expect(cellClass('actions', 'space-x-1 whitespace-nowrap')).toBe('px-1.5 text-right space-x-1 whitespace-nowrap');
    expect(cellClass('bmcIp', 'font-mono text-xs')).toBe('px-1.5 font-mono text-xs');
    expect(cellClass('nicMac', 'font-mono text-xs')).toBe('hidden @min-[96rem]:table-cell px-1.5 font-mono text-xs');
  });
});

describe('colClass', () => {
  it('returns each column its own width by id', () => {
    for (const column of COMMISSION_COLUMNS) {
      expect(colClass(column.id)).toBe(COL_CLASSES_BY_ID[column.id]);
    }
  });

  it('drops a column slot at the same tier its cells hide, so visible cells keep their own slots', () => {
    for (const column of COMMISSION_COLUMNS) {
      const classes = colClass(column.id).split(' ');
      expect(classes.includes('hidden')).toBe(column.minWidth > 0);
      expect(classes.some((name) => name.endsWith(':table-column'))).toBe(column.minWidth > 0);
      expect(tierPrefix(colClass(column.id))).toBe(tierPrefix(cellClass(column.id)));
    }
  });
});
