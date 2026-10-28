import type { DcimCableEnd, PowerConnection } from '@repo/api-client';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { consoleConnectionColumns, interfaceConnectionColumns, powerConnectionColumns } from '../connection-columns';

window.scrollTo = vi.fn();

const cable = { id: '6f1c2a90-0000-4000-8000-000000000000', label: null, status: 'CONNECTED' as const };

function end(port: DcimCableEnd['port'], device: DcimCableEnd['device']): DcimCableEnd {
  return { port, device, circuit: null, rack: null, zone: null };
}

const server = { id: 'd-1', name: 'gpu-01', role: 'Server' as const };
const pdu = { id: 'd-2', name: 'pdu-a', role: 'PDU' as const };

function Row<T>({ columns, row }: { columns: ServerColumnDef<T>[]; row: T }) {
  const table = useReactTable({ data: [row], columns, getCoreRowModel: getCoreRowModel() });
  return (
    <>
      {table
        .getRowModel()
        .rows[0]?.getVisibleCells()
        .map((cell) => (
          <div key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</div>
        ))}
    </>
  );
}

function renderRow<T>(columns: ServerColumnDef<T>[], row: T) {
  const rootRoute = createRootRoute({ component: () => <Row columns={columns} row={row} /> });
  const router = createRouter({ routeTree: rootRoute, history: createMemoryHistory({ initialEntries: ['/'] }) });
  return render(<RouterProvider router={router} />);
}

describe('connection columns', () => {
  it('links both interface ends and the cable', async () => {
    renderRow(interfaceConnectionColumns, {
      id: cable.id,
      cable,
      interfaceA: end({ id: 'if-1', name: 'eth0', type: 'INTERFACE' }, server),
      interfaceB: end({ id: 'if-2', name: 'swp1', type: 'INTERFACE' }, { id: 'd-3', name: 'leaf-01', role: 'Switch' }),
    });
    expect(await screen.findByRole('link', { name: /gpu-01/ })).toHaveAttribute('href', '/dcim/servers/d-1');
    expect(screen.getByRole('link', { name: /eth0/ })).toHaveAttribute('href', '/dcim/interfaces/if-1');
    expect(screen.getByRole('link', { name: /swp1/ })).toHaveAttribute('href', '/dcim/interfaces/if-2');
    expect(screen.getByRole('link', { name: /#6f1c2a90/ })).toHaveAttribute('href', `/dcim/cables/${cable.id}`);
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('links the console port and the console server port', async () => {
    renderRow(consoleConnectionColumns, {
      id: cable.id,
      cable,
      consolePort: end({ id: 'cp-1', name: 'console', type: 'CONSOLE_PORT' }, server),
      consoleServerPort: end({ id: 'csp-1', name: 'ttyS4', type: 'CONSOLE_SERVER_PORT' }, pdu),
    });
    expect(await screen.findByRole('link', { name: /^console/ })).toHaveAttribute('href', '/dcim/console-ports/cp-1');
    expect(screen.getByRole('link', { name: /ttyS4/ })).toHaveAttribute('href', '/dcim/console-server-ports/csp-1');
  });

  it('shows the feed side and links the outlet, with a dash for a missing power port', async () => {
    const row: PowerConnection = {
      id: cable.id,
      cable,
      powerPort: null,
      powerOutlet: end({ id: 'po-1', name: 'Outlet 3', type: 'POWER_OUTLET' }, pdu),
      feedSide: 'B',
    };
    renderRow(powerConnectionColumns, row);
    expect(await screen.findByRole('link', { name: /Outlet 3/ })).toHaveAttribute('href', '/dcim/power-outlets/po-1');
    expect(screen.getByText('Feed B')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });
});
