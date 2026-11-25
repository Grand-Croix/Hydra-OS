// @vitest-environment jsdom
// Proves the cable port picker searches the device's ports on the server, so ports past the first page stay reachable.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const { interfacesQuery } = vi.hoisted(() => ({
  interfacesQuery: vi.fn((_args: unknown) => ({
    data: { status: 200, body: { data: [{ id: 'iface-150', name: 'swp150' }] } },
  })),
}));

vi.mock('~/lib/api', () => {
  const noPorts = { useQuery: () => ({ data: undefined }) };
  return {
    tsr: {
      listDcimInterfaces: { useQuery: interfacesQuery },
      listDcimConsolePorts: noPorts,
      listDcimConsoleServerPorts: noPorts,
      listDcimPowerPorts: noPorts,
      listDcimPowerOutlets: noPorts,
      listDcimFrontPorts: noPorts,
      listDcimRearPorts: noPorts,
    },
  };
});
vi.mock('~/components/fk-comboboxes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/components/fk-comboboxes')>()),
  CircuitCombobox: () => null,
  CircuitSideCombobox: () => null,
  DeviceCombobox: () => null,
}));

import { CableTerminationFields } from '../cable-termination-picker';

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
});

function Harness() {
  const { control, setValue } = useForm({ defaultValues: { type: 'INTERFACE', device: 'device-1', port: '' } });
  return (
    <>
      <button type="button" onClick={() => setValue('device', 'device-2')}>
        switch device
      </button>
      <CableTerminationFields
        control={control}
        resetPort={() => {}}
        resetOwner={() => {}}
        ownerName="device"
        typeName="type"
        portName="port"
      />
    </>
  );
}

describe('CableTerminationFields port picker', () => {
  it('sends the typed text to the port search of the chosen type', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Select a port'));
    fireEvent.change(screen.getByPlaceholderText('Select a port'), { target: { value: 'swp150' } });

    await waitFor(() =>
      expect(interfacesQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ queryData: { query: { deviceId: 'device-1', search: 'swp150', pageSize: 100 } } }),
      ),
    );
    expect(screen.getByRole('option', { name: 'swp150' })).toBeTruthy();
  });

  it('clears the typed text when the device changes', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Select a port'));
    fireEvent.change(screen.getByPlaceholderText('Select a port'), { target: { value: 'swp150' } });
    fireEvent.click(screen.getByRole('button', { name: 'switch device', hidden: true }));

    await waitFor(() =>
      expect(interfacesQuery).toHaveBeenLastCalledWith(
        expect.objectContaining({ queryData: { query: { deviceId: 'device-2', search: undefined, pageSize: 100 } } }),
      ),
    );
  });
});
