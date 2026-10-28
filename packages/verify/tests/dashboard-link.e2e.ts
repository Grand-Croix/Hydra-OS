// Proves: the dashboard is reached from the sidebar and its link opens the page at /dashboard.
// Setup: creates a fresh customer owner with its own organization each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createMember } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { dashboardLink, dashboardPlaceholder, openDashboardFromNav } from '../support/dashboard.js';
import { expectAppShell } from '../support/organizations.js';

test('the sidebar dashboard link opens the dashboard', { timeout: 240_000 }, async ({ app, screen, browser }) => {
  const { user } = await createMember('dashboard-link');
  await signIn(app, screen, user.email, secrets.get('test-password'));
  await expectAppShell(screen);

  await expect(dashboardLink(screen)).toBeVisible();
  await openDashboardFromNav(app, screen);
  await expect(browser).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  await expect(dashboardLink(screen)).toHaveAttribute('aria-current', 'page');

  await app.open('/deployments');
  await expect(dashboardPlaceholder(screen)).toHaveCount(0);
  await expect(dashboardLink(screen)).not.toHaveAttribute('aria-current', 'page');

  await openDashboardFromNav(app, screen);
  await expect(browser).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
});
