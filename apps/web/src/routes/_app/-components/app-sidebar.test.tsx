import { render } from '@testing-library/react';
import { LayoutDashboard } from 'lucide-react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppSidebarProps } from '@repo/ui/components/app-sidebar';

import { AppSidebar } from './app-sidebar';

const sharedProps = vi.hoisted((): { current: AppSidebarProps | undefined } => ({ current: undefined }));

vi.mock('@repo/ui/components/app-sidebar', () => ({
  AppSidebar: (props: AppSidebarProps) => {
    sharedProps.current = props;
    return null;
  },
  DefaultLeafLink: () => null,
}));

const dashboard = { title: 'Dashboard', url: '/dashboard', icon: LayoutDashboard };

describe('AppSidebar', () => {
  beforeEach(() => {
    sharedProps.current = undefined;
  });

  it('passes the host dashboard link in the tenant view', () => {
    render(<AppSidebar sections={[]} dashboard={dashboard} view="tenant" />);

    expect(sharedProps.current?.dashboard).toBe(dashboard);
  });

  it('leaves the host dashboard link out of the operator view', () => {
    render(<AppSidebar sections={[]} dashboard={dashboard} view="operator" />);

    expect(sharedProps.current?.dashboard).toBeUndefined();
  });
});
