import type { IpAddressRead } from '@repo/api-client';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { useForm, type UseFormSetValue } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';

const D1 = '00000000-0000-4000-8000-000000000001';
const D2 = '00000000-0000-4000-8000-000000000002';
const D1_ETH0 = '00000000-0000-4000-8000-0000000000a1';
const D2_ETH0 = '00000000-0000-4000-8000-0000000000b1';

const INTERFACES_BY_DEVICE: Record<string, { id: string; name: string }[]> = {
  [D1]: [{ id: D1_ETH0, name: 'eth0' }],
  [D2]: [{ id: D2_ETH0, name: 'eth0' }],
};

interface UseQueryArgs {
  queryData: { query: { deviceId?: string } };
  enabled?: boolean;
}

vi.mock('~/lib/api', () => {
  const emptyQuery = { useQuery: () => ({ data: undefined }) };
  return {
    tsr: new Proxy(
      {
        listDcimInterfaces: {
          useQuery: ({ queryData, enabled }: UseQueryArgs) => {
            const deviceId = queryData.query.deviceId;
            if (enabled === false || !deviceId) return { data: undefined };
            return { data: { status: 200, body: { data: INTERFACES_BY_DEVICE[deviceId] ?? [] } } };
          },
        },
      },
      { get: (target, prop) => (prop in target ? Reflect.get(target, prop) : emptyQuery) },
    ),
  };
});

// Renders the options the combobox receives, so the test reads the list without opening a popover.
vi.mock('@repo/ui/form/form-combobox', () => ({
  FormCombobox: ({ label, options }: { label: string; options: { value: string; label: string }[] }) => (
    <ul aria-label={label}>
      {options.map((o) => (
        <li key={o.value} data-value={o.value}>
          {o.label}
        </li>
      ))}
    </ul>
  ),
}));

import { ipAddressFormValues, type IpAddressFormData } from './-ip-address-form';
import { IpAddressFormFields } from './-ip-address-form-fields';

const NOW = new Date('2026-11-04T00:00:00Z');

const ipAddress: IpAddressRead = {
  id: '00000000-0000-4000-8000-0000000000e1',
  address: '10.78.2.20/32',
  status: 'ACTIVE',
  dnsName: null,
  organizationId: '00000000-0000-4000-8000-0000000000f1',
  vrfId: null,
  assignedObjectType: null,
  assignedObjectId: null,
  interfaceId: D1_ETH0,
  natInsideId: null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  vrf: null,
  organization: { id: '00000000-0000-4000-8000-0000000000f1', name: 'Org' },
  interface: { id: D1_ETH0, name: 'eth0', device: { id: D1, name: 'cpu-1', role: null, zone: null, rack: null } },
  natInside: null,
  natOutside: [],
  parentPrefix: null,
  tags: [],
};

function renderEditForm() {
  let setValue: UseFormSetValue<IpAddressFormData> | undefined;
  function Harness() {
    const form = useForm<IpAddressFormData>({ defaultValues: ipAddressFormValues(ipAddress) });
    setValue = form.setValue;
    return <IpAddressFormFields control={form.control} setValue={form.setValue} ipAddress={ipAddress} />;
  }
  render(<Harness />);
  return {
    switchDevice: (deviceId: string) => act(() => setValue?.('deviceId', deviceId)),
  };
}

function interfaceOptionValues() {
  return within(screen.getByRole('list', { name: 'Interface' }))
    .queryAllByRole('listitem')
    .map((li) => li.getAttribute('data-value'));
}

afterEach(cleanup);

describe('IpAddressFormFields interface picker', () => {
  it("offers the address's saved interface while its own device is selected", () => {
    renderEditForm();

    expect(interfaceOptionValues()).toEqual([D1_ETH0]);
  });

  it("offers only the new device's interfaces after the device is switched", () => {
    const { switchDevice } = renderEditForm();

    switchDevice(D2);

    expect(interfaceOptionValues()).toEqual([D2_ETH0]);
  });
});
