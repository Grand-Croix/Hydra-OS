// Proves: the dashboard needs a session, and its sidebar differs by organization type and role.
// Setup: the seeded supplier owner, a fresh customer owner with its own org, and a teammate whose role cannot read projects.
import { test } from '@e2e-dev/web';
import { credentials, expect, secrets } from 'e2e';
import { createMember } from '../support/account.js';
import { signIn } from '../support/auth.js';
import {
  appShellIsMounted,
  dashboardPlaceholder,
  openDashboardFromNav,
  roleWithoutProjectAccess,
  sidebarLinkTitles,
} from '../support/dashboard.js';
import { expectAppShell } from '../support/organizations.js';

const SUPPLIER_ONLY = ['Zones', 'Prefixes', 'Racks', 'Manufacturers', 'Circuits', 'Sessions'];
const CUSTOMER_SECTIONS = 'Dashboard, Rentals and Organization Settings';

test(
  'the dashboard requires a session and its sidebar follows the organization and role',
  { timeout: 360_000 },
  async ({ app, agent, screen, browser }) => {
    await app.open('/dashboard');
    await expect(browser).toHaveURL(/\/auth\/login/, { timeout: 30_000 });
    await expect(dashboardPlaceholder(screen)).toHaveCount(0);

    const owner = credentials.user('owner');
    await signIn(app, screen, owner.username, owner.password);
    await expectAppShell(screen);
    await openDashboardFromNav(app, screen);
    await expect(browser).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    const supplierLinks = await sidebarLinkTitles(browser);
    expect(supplierLinks).toEqual(expect.arrayContaining(['Dashboard', ...SUPPLIER_ONLY]));
    await agent.assert('The sidebar has the infrastructure sections beside Dashboard.');

    await app.clearState();
    const customer = await createMember('dashboard-sidebar');
    await signIn(app, screen, customer.user.email, secrets.get('test-password'));
    await expectAppShell(screen);
    await app.open('/dashboard');
    await expect(dashboardPlaceholder(screen)).toBeVisible({ timeout: 30_000 });
    const customerLinks = await sidebarLinkTitles(browser);
    expect(customerLinks).toEqual(expect.arrayContaining(['Dashboard', 'Deployments', 'Members']));
    expect(customerLinks.filter((title) => SUPPLIER_ONLY.includes(title))).toEqual([]);
    await agent.assert(`The sidebar has ${CUSTOMER_SECTIONS}, and no zone, ipam or catalog sections.`);

    await app.clearState();
    const restricted = await roleWithoutProjectAccess('dashboard-limited');
    await signIn(app, screen, restricted.teammate.user.email, secrets.get('test-password'));
    await expectAppShell(screen);
    await openDashboardFromNav(app, screen);
    await expect(browser).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(dashboardPlaceholder(screen)).toBeVisible();
    expect(await appShellIsMounted(browser)).toBe(true);
    const restrictedLinks = await sidebarLinkTitles(browser);
    expect(restrictedLinks).toContain('Dashboard');
    expect(restrictedLinks).not.toContain('Event Log');
  },
);
