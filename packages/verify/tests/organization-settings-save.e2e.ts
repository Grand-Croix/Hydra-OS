// Proves: editing the name, contact email and country saves, confirms on screen, and survives a reload.
// Setup: a fresh owner's new org; every field is changed from the UI and re-read over the API after the reload.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectActiveOrganization, freshOrganizationName } from '../support/organizations.js';
import { countryTrigger, organizationSettings, saveChanges } from '../support/settings.js';
import { createTeam, signInToApp } from '../support/team.js';

test(
  'changing the name, contact email and country saves and persists',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('settings-save');
    const renamed = freshOrganizationName('renamed');
    const email = 'ops@verify.example.com';

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await expectActiveOrganization(screen, team.organization.name);
    await app.open('/organizations/settings');

    await screen.getByLabel('Organization Name').fill(renamed, { timeout: 30_000 });
    await screen.getByLabel('Contact Email').fill(email);
    await countryTrigger(screen).tap();
    await screen.getByRole('option', 'Japan').tap();
    await saveChanges(screen);
    await expect(screen.getByText('Settings saved successfully!')).toBeVisible();
    await agent.assert('A message confirms the settings were saved successfully.');

    expect(await organizationSettings(team.owner.api)).toMatchObject({ name: renamed, email, country: 'JP' });

    await app.open('/organizations/settings');
    await expect(screen.getByLabel('Organization Name')).toHaveValue(renamed, { timeout: 30_000 });
    await expect(screen.getByLabel('Contact Email')).toHaveValue(email);
    await expect(countryTrigger(screen)).toContainText('Japan');
    await expectActiveOrganization(screen, renamed);
  },
);
