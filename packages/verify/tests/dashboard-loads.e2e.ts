// Proves: the dashboard loads with no error and shows its placeholder, matching its baseline screenshot.
// Setup: creates a fresh customer owner with its own organization each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createMember } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { openDashboardFromNav } from '../support/dashboard.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'the dashboard loads without errors and shows what a customer sees today',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user } = await createMember('dashboard');
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);

    await openDashboardFromNav(app, screen);
    await expect(browser).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await expect(browser).toHaveTitle('Dashboard | BoSS');
    await expect(screen.getByText('Coming soon.')).toBeVisible();
    await expect(screen.getByText(/Shortcuts, alerts and recently viewed pages will land here/)).toBeVisible();
    await expect(screen.getByText('Something Went Wrong')).toHaveCount(0);

    await agent.assert(
      'The dashboard is an empty placeholder card titled Dashboard with the text Coming soon, and the sidebar, header and page frame are intact.',
    );
    await expect(screen).toHaveScreenshot('dashboard.png', {
      mask: [
        screen.getByRole('button', 'Organization and account menu'),
        screen.getByRole('button', { name: /^API/ }),
        screen.getByRole('button', { name: /^Notifications/ }),
      ],
    });
  },
);
