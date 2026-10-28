// Proves: an organization with no webhooks sees the empty state and an invitation to create one.
// Setup: a fresh owner's new org, which is guaranteed to have no webhooks because it was just created.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { expectActiveOrganization } from '../support/organizations.js';
import { createTeam, signInToApp } from '../support/team.js';
import { webhooks } from '../support/webhooks.js';

test('an organization with no webhooks shows the empty state', { timeout: 300_000 }, async ({ app, screen }) => {
  const team = await createTeam('hooks-empty');
  expect(await webhooks(team.owner.api)).toEqual([]);

  await signInToApp(app, screen, team.owner.user.email, secrets.get('test-password'));
  await expectActiveOrganization(screen, team.organization.name);
  await app.open('/organizations/webhooks');

  await expect(screen.getByRole('heading', 'No Webhooks')).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByText('Create a webhook to receive event notifications at your endpoint.')).toBeVisible();
  await expect(screen.getByRole('link', 'Create Your First Webhook')).toBeVisible();
});
