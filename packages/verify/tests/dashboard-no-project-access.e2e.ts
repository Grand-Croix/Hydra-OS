// Proves: a role that can read deployments but not projects still gets the app, not a crash screen.
// Setup: a fresh owner's new org with a teammate on a custom role holding only deployment:read.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { signIn } from '../support/auth.js';
import {
  appShellIsMounted,
  dashboardPlaceholder,
  openDashboardFromNav,
  roleWithoutProjectAccess,
} from '../support/dashboard.js';
import { expectAppShell } from '../support/organizations.js';

const NO_PROJECT_ACCESS = 'You do not have permission to view this organization';

test(
  'the landing page survives a role without deployment project access',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    const { teammate } = await roleWithoutProjectAccess('landing-no-projects');
    await signIn(app, screen, teammate.user.email, secrets.get('test-password'));
    await expectAppShell(screen);

    await expect(browser).toHaveURL(/\/deployments/, { timeout: 30_000 });
    await expect(screen.getByText(NO_PROJECT_ACCESS, { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByText('Something Went Wrong')).toHaveCount(0);
    expect(await appShellIsMounted(browser)).toBe(true);

    await openDashboardFromNav(app, screen);
    await expect(dashboardPlaceholder(screen)).toBeVisible({ timeout: 30_000 });
    expect(await appShellIsMounted(browser)).toBe(true);
  },
);
