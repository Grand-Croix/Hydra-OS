// Proves: creating an organization in onboarding makes the user its owner, adds a default project, and opens the app.
// Setup: creates a fresh user each run with no organization.
import { test } from '@e2e-dev/web';
import { expect, secrets, unique } from 'e2e';
import { createUser, signIn } from '../support/auth.js';
import {
  deploymentProjects,
  expectActiveOrganization,
  freshOrganizationName,
  memberships,
} from '../support/organizations.js';

test(
  'creating an organization makes the user its owner with a default project',
  { timeout: 240_000 },
  async ({ app, agent, screen, browser }) => {
    const { user, api } = await createUser();
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expect(browser).toHaveURL(/\/onboarding\/organization/, { timeout: 30_000 });

    const name = freshOrganizationName('onboarding');
    await agent.act('Create an organization with the given name. Stop when the deployments page opens.', {
      params: { name: unique(name) },
    });
    await expect(browser).toHaveURL(/\/deployments/, { timeout: 30_000 });
    await expectActiveOrganization(screen, `${name} · Owner`);
    await expect(screen.getByRole('heading', 'No deployments yet')).toBeVisible();
    await agent.assert('The deployments page shows no error message.');

    expect(await memberships(api)).toEqual([{ name, role: 'Owner', tenantType: 'DemandCustomer' }]);
    expect(await deploymentProjects(api)).toEqual([{ name: 'Default Project', isDefault: true }]);
  },
);
