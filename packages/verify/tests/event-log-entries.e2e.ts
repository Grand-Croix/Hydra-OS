// Proves: the event log lists a settings update and a webhook creation, each naming who did it and when.
// Setup: a fresh owner's new org that renames itself and creates a webhook before the page is opened.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectActiveOrganization, freshOrganizationName } from '../support/organizations.js';
import { setOrganizationSettings } from '../support/settings.js';
import { createTeam, signInToApp } from '../support/team.js';
import { createWebhook, webhookUrl } from '../support/webhooks.js';

test(
  'the event log lists a settings update and a webhook creation with actor and time',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('event-log');
    const renamed = freshOrganizationName('renamed');
    await setOrganizationSettings(team.owner.api, { name: renamed, country: 'FR' });
    await createWebhook(team.owner.api, { endpoint: webhookUrl('event-log'), events: ['DEVICE_LISTING_UPDATED'] });

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await expectActiveOrganization(screen, renamed);
    await app.open('/organizations/event-log');

    const settingsRow = screen.getByRole('row').filter({ hasText: team.owner.user.email }).filter({
      hasText: 'Organization',
    });
    await expect(settingsRow).toBeVisible({ timeout: 30_000 });
    await expect(settingsRow).toContainText('Updated');
    await expect(settingsRow).toContainText('EVIDENCE');
    await agent.assert('The event log shows an organization update made by the owner, recorded as evidence.');

    const hookRow = screen.getByRole('row').filter({ hasText: team.owner.user.email }).filter({ hasText: 'Webhook' });
    await expect(hookRow).toContainText('Created');
    await expect(settingsRow.getByRole('cell').first()).toContainText(/\d{4}/);
    await expect(hookRow.getByRole('cell').first()).toContainText(/\d{4}/);
  },
);
