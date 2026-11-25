import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const permissions = { can: (_resource: string, _action: string) => false, isLoading: false };

vi.mock('~/hooks/use-permissions', () => ({ usePermissions: () => permissions }));
vi.mock('~/components/boot-screen', () => ({ BootScreen: () => 'booting' }));

const { GatedPluginBody } = await import('../gated-plugin-body');

const required = { resource: 'device', action: 'power-control' };

afterEach(() => {
  permissions.can = () => false;
  permissions.isLoading = false;
});

describe('GatedPluginBody', () => {
  it('shows the boot screen while permissions load', () => {
    permissions.isLoading = true;

    render(
      <GatedPluginBody requiredPermission={required}>
        <div>body</div>
      </GatedPluginBody>,
    );

    expect(screen.getByText('booting')).toBeInTheDocument();
    expect(screen.queryByText('body')).not.toBeInTheDocument();
  });

  it('shows the access-denied card when the permission is absent', () => {
    render(
      <GatedPluginBody requiredPermission={required}>
        <div>body</div>
      </GatedPluginBody>,
    );

    expect(screen.getByText("You don't have permission to open this page.")).toBeInTheDocument();
    expect(screen.queryByText('body')).not.toBeInTheDocument();
  });

  it('renders the children when the permission is held', () => {
    permissions.can = (resource, action) => resource === required.resource && action === required.action;

    render(
      <GatedPluginBody requiredPermission={required}>
        <div>body</div>
      </GatedPluginBody>,
    );

    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('renders the children when no permission is required', () => {
    render(
      <GatedPluginBody requiredPermission={undefined}>
        <div>body</div>
      </GatedPluginBody>,
    );

    expect(screen.getByText('body')).toBeInTheDocument();
  });
});
