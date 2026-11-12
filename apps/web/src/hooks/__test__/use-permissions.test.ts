import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted((): { sessionPending: boolean; organizationsPending: boolean; permissions: string[] } => ({
  sessionPending: false,
  organizationsPending: false,
  permissions: [],
}));

vi.mock('@repo/auth/client', () => ({
  useSession: () => ({
    data: state.sessionPending ? undefined : { session: { activeOrganizationId: 'org-1' } },
    isPending: state.sessionPending,
  }),
}));

vi.mock('~/lib/api', () => ({
  tsr: {
    listOrganizations: {
      useQuery: () => ({
        data: state.organizationsPending
          ? undefined
          : { body: { data: [{ id: 'org-1', permissions: state.permissions }] } },
        isPending: state.organizationsPending,
      }),
    },
  },
}));

import { usePermissions } from '../use-permissions';

describe('usePermissions gate', () => {
  beforeEach(() => {
    state.sessionPending = false;
    state.organizationsPending = false;
    state.permissions = [];
  });

  it('shows an action disabled while the permissions load', () => {
    state.organizationsPending = true;

    const { result } = renderHook(() => usePermissions());

    expect(result.current.gate('dcim', 'delete')).toEqual({ visible: true, disabled: true });
  });

  it('shows a granted action enabled once the permissions load', () => {
    state.permissions = ['dcim:delete'];

    const { result } = renderHook(() => usePermissions());

    expect(result.current.gate('dcim', 'delete')).toEqual({ visible: true, disabled: false });
  });

  it('hides an action the loaded permissions exclude', () => {
    state.permissions = ['dcim:create'];

    const { result } = renderHook(() => usePermissions());

    expect(result.current.gate('dcim', 'delete')).toEqual({ visible: false, disabled: false });
  });
});
