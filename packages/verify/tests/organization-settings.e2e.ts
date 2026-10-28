// Proves: Settings shows the org's name, contact email and country, and Save stays disabled until a field changes.
// Setup: a fresh owner's new org, whose contact email and country are set over the API before the page opens.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectActiveOrganization } from '../support/organizations.js';
import { countryTrigger, organizationSettings, setOrganizationSettings } from '../support/settings.js';
import { createTeam, signInToApp } from '../support/team.js';

test(
  'settings shows the current name, contact email and country, and save waits for an edit',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('settings');
    expect(await organizationSettings(team.owner.api)).toMatchObject({ email: null, country: null });
    await setOrganizationSettings(team.owner.api, { email: 'billing@verify.example.com', country: 'DE' });

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await expectActiveOrganization(screen, team.organization.name);
    await app.open('/organizations/settings');

    await expect(screen.getByLabel('Organization Name')).toHaveValue(team.organization.name, { timeout: 30_000 });
    await expect(screen.getByLabel('Contact Email')).toHaveValue('billing@verify.example.com');
    await expect(countryTrigger(screen)).toContainText('Germany');
    await agent.assert(
      'The General Settings form shows the organization name, the contact email and Germany as the country.',
    );
    await expect(screen.getByRole('button', 'Save Changes')).toBeDisabled();

    await screen.getByLabel('Contact Email').fill('desk@verify.example.com');
    await expect(screen.getByRole('button', 'Save Changes')).toBeEnabled();
    await screen.getByLabel('Contact Email').fill('billing@verify.example.com');
    await expect(screen.getByRole('button', 'Save Changes')).toBeDisabled();
  },
);
