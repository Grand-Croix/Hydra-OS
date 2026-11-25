import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useBindingsQuery } = vi.hoisted(() => ({ useBindingsQuery: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: { getPrefixVrrpBindings: { useQuery: useBindingsQuery } },
}));

vi.mock('~/components/entity-chip', () => ({
  EntityChip: ({ label }: { label: ReactNode }) => <span>{label}</span>,
}));

import { PrefixVrrpBindingsCard } from '../prefix-vrrp-bindings-card';

describe('PrefixVrrpBindingsCard', () => {
  beforeEach(() => {
    useBindingsQuery.mockReset();
    useBindingsQuery.mockReturnValue({ data: undefined, isPending: true, isError: false });
  });

  it('asks for a zone before vrrp can be configured', () => {
    render(<PrefixVrrpBindingsCard prefixId="p1" vrrpVip={null} zoneId={null} />);

    expect(screen.getByText('Assign this prefix to a zone to configure VRRP.')).toBeInTheDocument();
    expect(useBindingsQuery).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
  });

  it('lists each zone controller by name with its interface and the vip', () => {
    useBindingsQuery.mockReturnValue({
      data: {
        status: 200,
        body: [{ bridgeId: 'b1', iface: 'eth0.100', bridge: { id: 'b1', name: 'spoke-alpha' } }],
      },
      isPending: false,
      isError: false,
    });

    render(<PrefixVrrpBindingsCard prefixId="p1" vrrpVip={{ id: 'ip1', address: '10.0.0.100/24' }} zoneId="z1" />);

    expect(screen.getByText('10.0.0.100/24')).toBeInTheDocument();
    expect(screen.getByText('spoke-alpha')).toBeInTheDocument();
    expect(screen.getByText('eth0.100')).toBeInTheDocument();
  });

  it('says when no zone controller binds the vip', () => {
    useBindingsQuery.mockReturnValue({ data: { status: 200, body: [] }, isPending: false, isError: false });

    render(<PrefixVrrpBindingsCard prefixId="p1" vrrpVip={null} zoneId="z1" />);

    expect(screen.getByText('No zone controllers bound')).toBeInTheDocument();
  });
});
