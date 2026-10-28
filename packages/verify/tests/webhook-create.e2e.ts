// Proves: creating a webhook demands a valid URL and at least one event, then reveals the signing secret only on creation.
// Setup: a fresh owner's new org with no webhooks; the secret is checked against the stored webhook and the page it left behind.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectActiveOrganization } from '../support/organizations.js';
import { createTeam, signInToApp } from '../support/team.js';
import { deleteWebhook, webhookRow, webhookUrl, webhooks } from '../support/webhooks.js';

const SECRET = /^[0-9a-f]{64}$/;

test(
  'creating a webhook needs a URL and an event, and shows the signing secret once',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const team = await createTeam('hook-create');
    const endpoint = webhookUrl('create');

    await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
    await expectActiveOrganization(screen, team.organization.name);
    await app.open('/organizations/webhooks');
    await screen.getByRole('link', 'Create Your First Webhook').tap({ timeout: 30_000 });

    await screen.getByRole('button', 'Create Webhook').tap();
    await expect(screen.getByText('Please enter a valid URL')).toBeVisible();
    await expect(screen.getByText('Select at least one event')).toBeVisible();
    expect(await webhooks(team.owner.api)).toEqual([]);

    await screen.getByLabel('Webhook URL').fill('not-a-url');
    await screen.getByRole('button', 'Create Webhook').tap();
    await expect(screen.getByText('Please enter a valid URL')).toBeVisible();
    await screen.getByLabel('Webhook URL').fill(endpoint);
    await screen.getByRole('button', 'Create Webhook').tap();
    await expect(screen.getByText('Select at least one event')).toBeVisible();
    await agent.assert('The form refuses to create the webhook until an event is picked.');
    expect(await webhooks(team.owner.api)).toEqual([]);

    await screen.getByRole('combobox', 'Events').tap();
    await screen.getByRole('option', 'Device Listing Updated').tap();
    await screen.getByRole('combobox', 'Events').press('Escape');
    await screen.getByRole('button', 'Create Webhook').tap();

    await expect(screen.getByRole('heading', 'Webhook Created')).toBeVisible({ timeout: 30_000 });
    const shown = screen.getByText(SECRET);
    await expect(shown).toBeVisible();
    await agent.assert('A dialog says the webhook was created and warns the signing secret will not be shown again.');
    const [created] = await webhooks(team.owner.api);
    if (!created) throw new Error('the webhook was not created');
    expect(await shown.textContent()).toHaveLength(64);

    await screen.getByRole('button', 'Done').tap();
    await expect(webhookRow(screen, endpoint)).toBeVisible({ timeout: 30_000 });
    await app.open(`/organizations/webhooks/edit/${created.id}`);
    await expect(screen.getByLabel('Webhook URL')).toHaveValue(endpoint, { timeout: 30_000 });
    await expect(screen.getByText(SECRET)).toHaveCount(0);
    await app.open('/organizations/webhooks');
    await expect(screen.getByText(SECRET)).toHaveCount(0);

    await deleteWebhook(team.owner.api, created.id);
  },
);
