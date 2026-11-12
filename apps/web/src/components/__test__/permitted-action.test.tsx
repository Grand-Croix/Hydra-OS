import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PermittedAction } from '../permitted-action';

const permissions = { granted: new Set<string>(), isLoading: false };

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({
    can: (resource: string, action: string) => permissions.granted.has(`${resource}:${action}`),
    isLoading: permissions.isLoading,
    permissions: permissions.granted,
  }),
}));

function renderEdit() {
  return render(
    <PermittedAction resource="ipam" action="update">
      {(pending) => <button disabled={pending}>Edit</button>}
    </PermittedAction>,
  );
}

describe('PermittedAction', () => {
  beforeEach(() => {
    permissions.granted = new Set();
    permissions.isLoading = false;
  });

  it('renders the action enabled when the permission is held', () => {
    permissions.granted = new Set(['ipam:update']);
    renderEdit();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
  });

  it('hides the action once permissions are known to exclude it', () => {
    permissions.granted = new Set(['ipam:create']);
    renderEdit();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('renders the action disabled while permissions load', () => {
    permissions.isLoading = true;
    renderEdit();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  });
});
