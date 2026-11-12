// @vitest-environment jsdom
import type { Gateway } from '@repo/api-client';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const GATEWAY_ID = '00000000-0000-4000-8000-000000000001';
const PREFIX_ID = '00000000-0000-4000-8000-000000000002';
const SAVED_IP_ID = '00000000-0000-4000-8000-000000000003';
const IN_PREFIX_IP_ID = '00000000-0000-4000-8000-000000000004';

const gateway: Gateway = {
  id: GATEWAY_ID,
  routingPriority: 7,
  vrfId: null,
  gatewayIpId: SAVED_IP_ID,
  prefixId: PREFIX_ID,
  gatewayIp: { id: SAVED_IP_ID, address: '192.168.200.10/24' },
  prefix: { id: PREFIX_ID, prefix: '192.168.200.128/26' },
  vrf: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const mutateAsync = vi.fn().mockResolvedValue({ status: 200 });
const navigate = vi.fn();

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  createFileRoute: () => () => ({ useParams: () => ({ gatewayId: GATEWAY_ID }) }),
  useNavigate: () => navigate,
}));

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    getGateway: { useQuery: () => ({ data: { status: 200, body: gateway }, isPending: false }) },
    updateGateway: { useMutation: () => ({ mutateAsync, isPending: false }) },
    // The prefix query matches by containment, so it never returns the saved IP that lies outside the prefix.
    listIpsInPrefix: {
      useQuery: () => ({ data: { status: 200, body: [{ id: IN_PREFIX_IP_ID, address: '192.168.200.130/26' }] } }),
    },
  },
}));

vi.mock('~/components/fk-comboboxes', () => ({
  PrefixCombobox: () => null,
  VrfCombobox: () => null,
}));

// Lists the options the select receives, so the test reads them without opening a popover.
vi.mock('@repo/ui/form/form-select', () => ({
  FormSelect: ({ label, options }: { label: string; options: { value: string; label: string }[] }) => (
    <ul aria-label={label}>
      {options.map((o) => (
        <li key={o.value} data-value={o.value}>
          {o.label}
        </li>
      ))}
    </ul>
  ),
}));

import { EditGatewayPage } from './edit';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('EditGatewayPage', () => {
  it('saves a new routing priority when the saved gateway IP lies outside its prefix', async () => {
    render(<EditGatewayPage />);

    expect(await screen.findByRole('list', { name: 'Gateway IP' })).toHaveTextContent('192.168.200.10/24');

    fireEvent.change(screen.getByLabelText('Routing Priority'), { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync).toHaveBeenCalledWith({
      params: { id: GATEWAY_ID },
      body: { gatewayIpId: SAVED_IP_ID, prefixId: PREFIX_ID, vrfId: null, routingPriority: -3 },
    });
  });
});
