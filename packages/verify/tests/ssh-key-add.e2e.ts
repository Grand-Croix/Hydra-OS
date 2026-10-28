// Proves: a valid ssh-ed25519 key and a valid ecdsa-sha2-nistp256 key can both be added and are listed.
// Setup: creates a fresh user with its own organization and freshly generated keys each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createMember, freshSshKey, sshKeyRow, sshKeys, submitSshKey } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';

test('an ed25519 key and an ecdsa key are both added and listed', { timeout: 300_000 }, async ({ app, screen }) => {
  const { user, api } = await createMember('ssh-add');
  await signIn(app, screen, user.email, secrets.get('test-password'));
  await expectAppShell(screen);
  await app.open('/account/ssh-keys');
  await expect(screen.getByText('No SSH keys yet. Add one to get started.')).toBeVisible({ timeout: 30_000 });

  for (const [name, type] of [
    ['Work laptop', 'ssh-ed25519'],
    ['Build server', 'ecdsa-sha2-nistp256'],
  ] as const) {
    await screen.getByRole('link', 'Add Key').tap();
    await submitSshKey(screen, name, freshSshKey(type));
    await expect(screen.getByText('SSH key added successfully').first()).toBeVisible();
    await expect(sshKeyRow(screen, name)).toBeVisible();
  }

  const listed = await sshKeys(api);
  expect(listed.map((key) => key.name).sort()).toEqual(['Build server', 'Work laptop']);
  for (const key of listed) await expect(sshKeyRow(screen, key.name)).toContainText(key.fingerprint);
});
