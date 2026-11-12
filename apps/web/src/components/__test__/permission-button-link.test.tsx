import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const permissions = { can: vi.fn(), isLoading: false };

vi.mock('~/hooks/use-permissions', () => ({
  usePermissions: () => ({ ...permissions, permissions: new Set<string>() }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { PermissionButtonLink } from '../permission-button-link';

function renderLink(props: { disabled?: boolean } = {}) {
  return render(
    <PermissionButtonLink resource="tag" action="update" to="/tags" {...props}>
      Edit
    </PermissionButtonLink>,
  );
}

describe('PermissionButtonLink', () => {
  beforeEach(() => {
    permissions.can.mockReset();
    permissions.isLoading = false;
  });

  it('renders an enabled link when the permission is granted', () => {
    permissions.can.mockReturnValue(true);

    renderLink();

    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/tags');
    expect(permissions.can).toHaveBeenCalledWith('tag', 'update');
  });

  it('renders nothing once permissions exclude the action', () => {
    permissions.can.mockReturnValue(false);

    renderLink();

    expect(screen.queryByText('Edit')).toBeNull();
  });

  it('renders a disabled button while permissions load', () => {
    permissions.isLoading = true;
    permissions.can.mockReturnValue(false);

    renderLink();

    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
    expect(screen.queryByRole('link')).toBeNull();
    expect(permissions.can).not.toHaveBeenCalled();
  });

  it('keeps a caller-disabled action disabled when the permission is granted', () => {
    permissions.can.mockReturnValue(true);

    renderLink({ disabled: true });

    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  });
});
