import { createFileRoute, Link, Navigate, Outlet, useLocation, useMatches, useNavigate } from '@tanstack/react-router';
import {
  ArrowLeftRight,
  BadgeCheck,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Building,
  Building2,
  Cable,
  Check,
  Cpu,
  Database,
  Earth,
  EthernetPort,
  Factory,
  FlaskConical,
  Globe,
  KeyRound,
  Laptop,
  Layers,
  Layers3,
  LayoutDashboard,
  List,
  Loader2,
  LogOut,
  MapPin,
  Network,
  Paintbrush,
  Palette,
  PanelBottom,
  PanelTop,
  Plug,
  PlugZap,
  Plus,
  RectangleEllipsis,
  Rocket,
  Route as RouteIcon,
  Router,
  Rows3,
  Ruler,
  ScrollText,
  Server,
  Settings2,
  Shapes,
  SlidersHorizontal,
  Snowflake,
  SquareTerminal,
  Tag,
  Terminal,
  Unplug,
  UserCog,
  Users,
  Warehouse,
  Waypoints,
  Webhook,
  Zap,
} from 'lucide-react';
import * as React from 'react';
import { useLayoutEffect, useState } from 'react';

import { signOut, useSession } from '@repo/auth/client';
import { ApiMonitorContext, BottomBar, useApiMonitorProvider } from '@repo/ui/bottom-bar';
import { Avatar, AvatarFallback } from '@repo/ui/components/avatar';
import { Badge } from '@repo/ui/components/badge';
import { BreadcrumbTypewriter } from '@repo/ui/components/breadcrumb-typewriter';
import { Button } from '@repo/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { PageDescription } from '@repo/ui/components/page-description';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@repo/ui/components/sidebar';
import { getSectionForPathname, getVisibleLeaves, type NavFlatSection, type NavSection } from '@repo/ui/lib/nav';
import { ThemeSelector } from '@repo/ui/theme-selector';
import { NotificationsBell } from '~/components/notifications-bell';
import { mergeNavSections } from '~/lib/nav';
import { AppSidebar } from './-components/app-sidebar';

import { useNavigationShortcuts } from '@repo/ui/hooks/use-navigation-shortcuts';
import { AppSearch, AppSearchProvider, AppSearchTrigger } from '~/components/app-search';
import { NotFound } from '~/components/not-found';
import { RouteError } from '~/components/route-error';
import { useActiveOrganizationId } from '~/hooks/use-active-organization-id';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { isLocalSimulationEnabled } from '~/lib/env';
import { getLandingRoute } from '~/lib/landing-route';
import { getDocsUrl } from '~/lib/runtime-config';
import { sanitizeRedirect } from '~/lib/safe-redirect';
import { PluginSlot, publicRedirectFromPluginAppMount, usePluginRegistry } from '~/plugin-host';
import { buildPluginSections } from '~/plugin-host/build-plugin-sections';

export const Route = createFileRoute('/_app')({
  component: AppLayout,
  errorComponent: RouteError,
  notFoundComponent: NotFound,
});

function AppLayout() {
  const { data: session, isPending: sessionPending } = useSession();
  const activeOrgId = useActiveOrganizationId();
  const location = useLocation();
  const pluginRegistry = usePluginRegistry();

  const { data: organizations, isPending: organizationsPending } = tsr.listOrganizations.useQuery({
    queryKey: ['organizations'],
    queryData: { query: { pageSize: 100 } },
  });

  const apiMonitor = useApiMonitorProvider();

  const publicPluginHref = publicRedirectFromPluginAppMount(
    location.pathname,
    location.searchStr,
    pluginRegistry.publicRoutes,
  );
  useLayoutEffect(() => {
    if (!publicPluginHref) return;
    window.location.replace(publicPluginHref);
  }, [publicPluginHref]);
  if (publicPluginHref) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center">
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (sessionPending) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center">
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
      </div>
    );
  }

  // This layout stays mounted while its own redirect to /auth is pending; a second Navigate would drop the target.
  if (location.pathname.startsWith('/auth')) return null;

  if (!session || !session.user) {
    const redirect = sanitizeRedirect(location.pathname);
    return <Navigate to="/auth/login" search={redirect ? { redirect } : {}} />;
  }

  if (!session.user.twoFactorEnabled && !import.meta.env.DEV && !isLocalSimulationEnabled()) {
    const redirect = sanitizeRedirect(location.pathname);
    return <Navigate to="/auth/setup-two-factor" search={redirect ? { redirect } : {}} />;
  }

  if (organizationsPending) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center">
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (organizations && (organizations.body.data.length === 0 || !activeOrgId)) {
    const redirect = sanitizeRedirect(location.pathname);
    return <Navigate to="/onboarding/organization" search={redirect ? { redirect } : {}} />;
  }

  return (
    <ApiMonitorContext.Provider value={apiMonitor}>
      <SidebarProvider className="flex h-screen overflow-hidden">
        <AppSearchProvider>
          <AppShellContent session={session} location={location} activeOrgId={activeOrgId} />
        </AppSearchProvider>
      </SidebarProvider>
    </ApiMonitorContext.Provider>
  );
}

interface AppShellContentProps {
  session: NonNullable<ReturnType<typeof useSession>['data']>;
  location: ReturnType<typeof useLocation>;
  activeOrgId: string | undefined;
}

function AppShellContent({ session, location, activeOrgId }: AppShellContentProps) {
  const navigate = useNavigate();
  const queryClient = tsr.useQueryClient();
  const { refetch: refetchSession } = useSession();

  useNavigationShortcuts();

  const { data: organizations } = tsr.listOrganizations.useQuery({
    queryKey: ['organizations'],
    queryData: { query: { pageSize: 100 } },
  });

  const { data: invitations } = tsr.listMyInvitations.useQuery({
    queryKey: ['my-invitations'],
    queryData: { query: { pageSize: 100 } },
  });

  const { mutateAsync: acceptInvitationMutation } = tsr.acceptMyInvitation.useMutation();
  const { mutateAsync: setActiveOrgMutation } = tsr.setActiveOrganization.useMutation();
  const { mutateAsync: rejectInvitationMutation } = tsr.rejectMyInvitation.useMutation({
    meta: { successMessage: 'Invitation declined' },
  });

  const [isSwitchingOrg, setIsSwitchingOrg] = useState(false);
  const [acceptingInvitationId, setAcceptingInvitationId] = useState<string | null>(null);
  const [rejectingInvitationId, setRejectingInvitationId] = useState<string | null>(null);

  const user = session.user as { id: string; name: string; email: string; firstName?: string; lastName?: string };
  const firstName = user.firstName || user.name?.split(' ')[0] || '';
  const lastName = user.lastName || user.name?.split(' ')[1] || '';

  const orgs = organizations?.body?.data;
  React.useEffect(() => {
    if (!activeOrgId && orgs && orgs.length > 0) {
      setActiveOrgMutation({ params: { id: orgs[0].id }, body: {} })
        .then(() => refetchSession())
        .catch((err) => console.error('Failed to auto-select organization:', err));
    }
  }, [activeOrgId, orgs]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeOrg = orgs?.find((o) => o.id === activeOrgId);
  const tenantType = activeOrg?.tenantType || 'DemandCustomer';
  const isSupplier = tenantType === 'SupplyCustomer';

  const handleOrgChange = async (orgId: string) => {
    if (orgId === activeOrgId) return;
    try {
      setIsSwitchingOrg(true);
      await setActiveOrgMutation({ params: { id: orgId }, body: {} });
      void refetchSession();
      queryClient.clear();
      const switchedOrg = organizations?.body?.data?.find((o) => o.id === orgId);
      navigate({ to: getLandingRoute(switchedOrg?.tenantType) });
    } catch (err) {
      console.error('Failed to switch organization:', err);
    } finally {
      setIsSwitchingOrg(false);
    }
  };

  const pendingInvitations = invitations?.status === 200 ? invitations.body.data : [];

  const handleAcceptInvitation = async (invitation: (typeof pendingInvitations)[0]) => {
    try {
      setAcceptingInvitationId(invitation.id);
      await acceptInvitationMutation({
        params: { invitationId: invitation.id },
        body: {},
      });
      await setActiveOrgMutation({ params: { id: invitation.organizationId }, body: {} });
      void refetchSession();
      queryClient.clear();
      navigate({ to: getLandingRoute() });
    } catch (err) {
      console.error('Failed to accept invitation:', err);
    } finally {
      setAcceptingInvitationId(null);
    }
  };

  const handleRejectInvitation = async (invitation: (typeof pendingInvitations)[0]) => {
    setRejectingInvitationId(invitation.id);
    try {
      await rejectInvitationMutation({
        params: { invitationId: invitation.id },
        body: {},
      });
      void queryClient.invalidateQueries({ queryKey: ['my-invitations'] });
    } finally {
      setRejectingInvitationId(null);
    }
  };

  const handleLogout = () => {
    signOut({
      fetchOptions: {
        onSuccess: () => {
          queryClient.clear();
          navigate({ to: '/auth/login' });
        },
      },
    });
  };

  const platformNav: NavFlatSection[] = [];

  if (isSupplier) {
    platformNav.push(
      {
        title: 'Zone Management',
        icon: Database,
        items: [
          { title: 'Zones', url: '/dcim/zones', icon: Warehouse },
          { title: 'Regions', url: '/dcim/regions', icon: Earth },
          { title: 'Facilities', url: '/dcim/facilities', icon: Building2 },
          { title: 'Bridges', url: '/dcim/bridges', icon: Router },
          { title: 'Servers', url: '/dcim/servers', icon: Laptop },
          { title: 'Switches', url: '/dcim/switches', icon: Network },
          { title: 'Routers', url: '/dcim/routers', icon: RouteIcon },
          { title: 'PDUs', url: '/dcim/pdus', icon: Zap },
          { title: 'CDUs', url: '/dcim/cdus', icon: Snowflake },
          { title: 'Patch Panels', url: '/dcim/patch-panels', icon: RectangleEllipsis },
          { title: 'Rack Brushes', url: '/dcim/rack-brushes', icon: Paintbrush },
          { title: 'Test Runs', url: '/dcim/test-runs', icon: FlaskConical },
        ],
      },
      {
        title: 'IPAM',
        icon: Globe,
        items: [
          { title: 'VRFs', url: '/ipam/vrfs', icon: RouteIcon },
          { title: 'Prefixes', url: '/ipam/prefixes', icon: Network },
          { title: 'VLANs', url: '/ipam/vlans', icon: Layers },
          { title: 'IP Addresses', url: '/ipam/ip-addresses', icon: MapPin },
          { title: 'IP Ranges', url: '/ipam/ip-ranges', icon: Ruler },
          { title: 'ASNs', url: '/ipam/asns', icon: Globe },
          { title: 'VLAN Groups', url: '/ipam/vlan-groups', icon: Layers3 },
          { title: 'Gateways', url: '/ipam/gateways', icon: Waypoints },
          { title: 'Roles', url: '/ipam/roles', icon: Bookmark },
        ],
      },
      {
        title: 'Physical Infrastructure',
        icon: Building2,
        items: [
          { title: 'Racks', url: '/dcim/racks', icon: Rows3 },
          { title: 'Rack Roles', url: '/dcim/rack-roles', icon: BookmarkCheck },
          { title: 'Interfaces', url: '/dcim/interfaces', icon: EthernetPort },
          { title: 'Connections', url: '/dcim/connections', icon: Cable },
          { title: 'Cables', url: '/dcim/cables', icon: Cable },
          { title: 'Console Ports', url: '/dcim/console-ports', icon: Terminal },
          { title: 'Console Server Ports', url: '/dcim/console-server-ports', icon: SquareTerminal },
          { title: 'Power Ports', url: '/dcim/power-ports', icon: Plug },
          { title: 'Power Outlets', url: '/dcim/power-outlets', icon: PlugZap },
          { title: 'Front Ports', url: '/dcim/front-ports', icon: PanelTop },
          { title: 'Rear Ports', url: '/dcim/rear-ports', icon: PanelBottom },
        ],
      },
      {
        title: 'Catalog',
        icon: Shapes,
        items: [
          { title: 'Manufacturers', url: '/manufacturers', icon: Factory },
          { title: 'Device Models', url: '/device-models', icon: Cpu },
          { title: 'Tags', url: '/tags', icon: Tag },
        ],
      },
      {
        title: 'Circuits',
        icon: Cable,
        items: [
          { title: 'Circuits', url: '/circuits/circuits', icon: Cable },
          { title: 'Providers', url: '/circuits/providers', icon: Building },
          { title: 'Provider Networks', url: '/circuits/provider-networks', icon: Waypoints },
          { title: 'Circuit Types', url: '/circuits/circuit-types', icon: Shapes },
          { title: 'Terminations', url: '/circuits/circuit-terminations', icon: Unplug },
        ],
      },
      {
        title: 'BGP',
        icon: Network,
        items: [
          { title: 'Sessions', url: '/bgp/sessions', icon: ArrowLeftRight },
          { title: 'Peer Groups', url: '/bgp/peer-groups', icon: Users },
          { title: 'Prefix Lists', url: '/bgp/prefix-lists', icon: List },
        ],
      },
    );
  }

  platformNav.push({
    title: 'Rentals',
    icon: Server,
    items: [
      { title: 'Deployments', url: '/deployments', icon: Rocket },
      { title: 'Servers Available', url: '/inventory/categories', icon: Server },
    ],
  });

  platformNav.push({
    title: 'Documentation',
    icon: BookOpen,
    items: [{ title: 'Overview', url: getDocsUrl(), icon: BookOpen, external: true }],
  });

  if (activeOrg) {
    platformNav.push({
      title: 'Organization Settings',
      icon: Settings2,
      footer: true,
      items: [
        { title: 'Members', url: '/organizations/members', icon: Users },
        { title: 'Roles', url: '/organizations/roles', icon: UserCog },
        { title: 'API Keys', url: '/organizations/api-keys', icon: KeyRound },
        { title: 'Webhooks', url: '/organizations/webhooks', icon: Webhook },
        ...(activeOrg.permissions?.includes('event-log:access')
          ? [{ title: 'Event Log', url: '/organizations/event-log', icon: ScrollText }]
          : []),
        { title: 'Settings', url: '/organizations/settings', icon: SlidersHorizontal },
      ],
    });
  }

  const pluginRegistry = usePluginRegistry();
  const { can, isLoading: isLoadingPermissions } = usePermissions();
  const sections: NavSection[] = mergeNavSections(
    platformNav,
    buildPluginSections(pluginRegistry.slots.get('sidebar-nav') ?? [], can, isLoadingPermissions),
  );

  return (
    <>
      <AppSidebar sections={sections} dashboard={{ title: 'Dashboard', url: '/dashboard', icon: LayoutDashboard }} />

      <SidebarInset className="bg-bg-primary relative flex min-w-0 flex-col">
        {isSwitchingOrg && (
          <div className="bg-background/80 absolute inset-0 z-50 flex items-center justify-center backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
              <span className="text-muted-foreground text-sm">Switching organization...</span>
            </div>
          </div>
        )}
        <header className="border-sidebar-border bg-bg-primary flex h-16 w-full shrink-0 items-center gap-3 border-b px-4">
          <SidebarTrigger />
          <div className="min-w-0 flex-1">
            <AppBreadcrumbs sections={sections} />
          </div>
          <div className="flex items-center gap-1">
            <NotificationsBell organizationId={activeOrgId} />
            <ThemeSelector />
          </div>
          <div className="hidden md:block">
            <AppSearchTrigger />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Organization and account menu"
                className="border-border-dim text-text-dim hover:text-text-primary hover:bg-accent/10 relative flex h-9 items-center gap-2.5 rounded-md border px-2.5 font-mono text-sm font-medium transition-colors"
              >
                <span className="hidden truncate sm:inline">
                  {activeOrg?.name || 'No Organization'}
                  {activeOrg?.role ? ` · ${activeOrg.role}` : ''}
                </span>
                <span className="bg-sidebar-section-bg text-accent inline-flex h-6 items-center rounded-sm px-1.5 font-mono text-xs font-bold">
                  {firstName?.[0]?.toUpperCase() || 'U'}
                  {lastName?.[0]?.toUpperCase() || 'U'}
                </span>
                {pendingInvitations.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white">
                    {pendingInvitations.length}
                  </span>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-72" align="end" sideOffset={8}>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <Avatar className="h-8 w-8">
                    <AvatarFallback>
                      {firstName?.[0]?.toUpperCase() || 'U'}
                      {lastName?.[0]?.toUpperCase() || 'U'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">
                      {firstName} {lastName}
                    </span>
                    <span className="truncate text-xs">{user.email || ''}</span>
                  </div>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-muted-foreground text-xs">Organizations</DropdownMenuLabel>
              <DropdownMenuGroup className="max-h-72 overflow-y-auto overscroll-contain">
                {organizations?.body?.data
                  ?.slice()
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((org, index) => {
                    const isCurrentOrg = org.id === activeOrgId;
                    return (
                      <DropdownMenuItem
                        key={org.id}
                        className="gap-2 p-2"
                        disabled={isSwitchingOrg}
                        onClick={() => handleOrgChange(org.id)}
                      >
                        <div className="flex size-6 items-center justify-center rounded-md border">
                          {isCurrentOrg ? (
                            <Check className="size-3.5 shrink-0" />
                          ) : (
                            <Building2 className="size-3.5 shrink-0" />
                          )}
                        </div>
                        <span className={isCurrentOrg ? 'font-medium' : ''}>{org.name}</span>
                        <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
                      </DropdownMenuItem>
                    );
                  })}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className="gap-2 p-2">
                <Link to="/onboarding/organization" search={{ create: true }}>
                  <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                    <Plus className="size-4" />
                  </div>
                  <div className="text-muted-foreground font-medium">Create Organization</div>
                </Link>
              </DropdownMenuItem>
              {pendingInvitations.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-muted-foreground flex items-center gap-2 text-xs">
                    Pending Invitations
                    <Badge variant="secondary" className="px-1 py-0 text-xs">
                      {pendingInvitations.length}
                    </Badge>
                  </DropdownMenuLabel>
                  {pendingInvitations.map((invitation) => {
                    const isBusy = acceptingInvitationId !== null || rejectingInvitationId !== null;
                    return (
                      <div key={invitation.id} className="px-2 py-1">
                        <div className="bg-muted/20 rounded-lg border p-2">
                          <div className="text-muted-foreground mb-2 text-xs">
                            You&apos;ve been invited to join{' '}
                            <span className="font-medium">{invitation.organizationName}</span>
                            {' as '}
                            <span className="capitalize">{invitation.role}</span>
                          </div>
                          <div className="flex gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 flex-1 text-xs"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleRejectInvitation(invitation);
                              }}
                              disabled={isBusy}
                            >
                              {rejectingInvitationId === invitation.id ? (
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                              ) : null}
                              Decline
                            </Button>
                            <Button
                              size="sm"
                              className="h-6 flex-1 text-xs"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleAcceptInvitation(invitation);
                              }}
                              disabled={isBusy}
                            >
                              {acceptingInvitationId === invitation.id ? (
                                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                              ) : (
                                <Check className="mr-1 h-3 w-3" />
                              )}
                              Accept
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2 p-2" asChild>
                <Link to="/account/profile">
                  <BadgeCheck className="size-4" />
                  Account Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2 p-2" asChild>
                <Link to="/account/theme">
                  <Palette className="size-4" />
                  Theme
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2 p-2" onClick={handleLogout}>
                <LogOut className="size-4" />
                Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="h-full overflow-y-auto px-4 pt-4 pb-14">
            {activeOrgId !== undefined && (
              <PluginSlot name="app-banner" pathname={location.pathname} organizationId={activeOrgId} />
            )}
            <PageDescription />
            <Outlet />
          </div>
        </div>
      </SidebarInset>

      <AppSearch leaves={getVisibleLeaves(sections)} />

      <BottomBar />
    </>
  );
}

function nonNavSectionLabel(pathname: string): string | null {
  if (pathname.startsWith('/account')) return 'Account';
  if (pathname.startsWith('/admin/')) return 'Admin';
  if (pathname.startsWith('/rentals/')) return 'Rentals';
  return null;
}

function AppBreadcrumbs({ sections }: { sections: NavSection[] }) {
  const matches = useMatches();
  const location = useLocation();

  const crumbs = matches.flatMap((match) => {
    const breadcrumb = match.staticData?.breadcrumb;
    if (!breadcrumb) return [];
    const value = typeof breadcrumb === 'function' ? breadcrumb(match.loaderData) : breadcrumb;
    const items = typeof value === 'string' ? [{ label: value, path: match.pathname }] : value;
    return items.map((item, index) => ({ id: `${match.id}:${index}`, ...item }));
  });

  const section = getSectionForPathname(sections, location.pathname)?.title ?? nonNavSectionLabel(location.pathname);
  const sectionCrumb = section ? [{ id: '__section', label: section, muted: true }] : [];

  return <BreadcrumbTypewriter crumbs={[...sectionCrumb, ...crumbs]} />;
}
