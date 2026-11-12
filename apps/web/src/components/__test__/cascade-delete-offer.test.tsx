import type { DeleteImpact } from '@repo/api-client';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CascadeDeleteButton, CascadeDeleteOffer, isConflict } from '../cascade-delete-offer';

const permissions = { granted: new Set<string>(), isLoading: false };

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({
    can: (resource: string, action: string) => permissions.granted.has(`${resource}:${action}`),
    isLoading: permissions.isLoading,
    permissions: permissions.granted,
  }),
}));

const impact: DeleteImpact = {
  permission: 'dcim:delete',
  removes: [
    { recordType: 'cable', count: 1, permission: 'dcim:delete' },
    { recordType: 'ip-address', count: 2, permission: 'ipam:delete' },
  ],
  refusal: null,
};

function renderOffer(onConfirm = vi.fn()) {
  render(
    <>
      <CascadeDeleteOffer impact={impact} noun="interface" />
      <CascadeDeleteButton impact={impact} isPending={false} onConfirm={onConfirm} />
    </>,
  );
  return onConfirm;
}

describe('CascadeDeleteOffer', () => {
  beforeEach(() => {
    permissions.granted = new Set();
    permissions.isLoading = false;
  });

  it('lists what the cascade removes and confirms it when every delete permission is held', () => {
    permissions.granted = new Set(['dcim:delete', 'ipam:delete']);
    const onConfirm = renderOffer();

    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['1 cable', '2 IP addresses']);
    fireEvent.click(screen.getByRole('button', { name: 'Delete everything' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('hides the cascade and says why when a permission for one of the removed kinds is missing', () => {
    permissions.granted = new Set(['dcim:delete']);
    renderOffer();

    expect(screen.queryByRole('button', { name: 'Delete everything' })).toBeNull();
    expect(screen.getByText("You don't have permission to delete all of these records.")).toBeInTheDocument();
  });

  it('renders the cascade disabled while permissions load', () => {
    permissions.isLoading = true;
    renderOffer();

    expect(screen.getByRole('button', { name: 'Delete everything' })).toBeDisabled();
  });

  it("says why instead of offering the cascade when it would reach another organization's records", () => {
    permissions.granted = new Set(['dcim:delete', 'ipam:delete']);
    const refusal = 'This port is tied to 1 cable another organization owns, so it cannot be force-deleted.';
    render(
      <>
        <CascadeDeleteOffer impact={{ ...impact, refusal }} noun="interface" />
        <CascadeDeleteButton impact={{ ...impact, refusal }} isPending={false} onConfirm={vi.fn()} />
      </>,
    );

    expect(screen.getByText(refusal)).toBeInTheDocument();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete everything' })).toBeNull();
  });

  it('offers nothing until the impact has loaded', () => {
    permissions.granted = new Set(['dcim:delete', 'ipam:delete']);
    render(<CascadeDeleteButton impact={undefined} isPending={false} onConfirm={vi.fn()} />);

    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('isConflict', () => {
  it('recognizes the refused delete ts-rest rejects with', () => {
    expect(isConflict({ status: 409, body: { message: 'in use' } })).toBe(true);
    expect(isConflict({ status: 403, body: {} })).toBe(false);
    expect(isConflict(new Error('network'))).toBe(false);
  });
});
