// Proves: a user in two organizations signs in to the one used last and can choose the other from the account menu.
// Setup: creates a fresh user who owns two new customer organizations; the second is the last used.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import {
  createOrganization,
  expectActiveOrganization,
  openAccountMenu,
  setActiveOrganization,
} from '../support/organizations.js';

test(
  'a user in two organizations can choose either one after sign-in',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user, api } = await createUser();
    const first = await createOrganization(api, 'first');
    const second = await createOrganization(api, 'second');
    await setActiveOrganization(api, second.id);

    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expect(browser).toHaveURL(/\/deployments/, { timeout: 30_000 });
    await expectActiveOrganization(screen, second.name);

    await openAccountMenu(screen);
    await agent.assert(`The open menu lists the organizations "${first.name}" and "${second.name}".`);
    await screen.getByRole('menuitem', first.name, { exact: false }).tap();
    await expectActiveOrganization(screen, first.name);
  },
);
