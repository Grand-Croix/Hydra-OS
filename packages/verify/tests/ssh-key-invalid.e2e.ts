// Proves: a key of an unknown type, a malformed key and a duplicate key are each refused with a clear message.
// Setup: creates a fresh user with its own organization and one key added over the API each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { addSshKey, createMember, freshSshKey, sshKeys, submitSshKey } from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';

test(
  'an unknown, malformed or duplicate ssh key is refused with a clear message',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    const { user, api } = await createMember('ssh-invalid');
    const existing = freshSshKey('ssh-ed25519');
    const added = await addSshKey(api, 'Work laptop', existing);
    const [type, blob] = existing.split(' ');
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);
    await app.open('/account/ssh-keys/create');

    await submitSshKey(screen, 'Unknown type', `ssh-foo ${blob}`);
    await agent.assert('The page says the key type is not supported.');
    await submitSshKey(screen, 'Malformed', `${type} ${blob?.slice(0, 40)}`);
    await agent.assert('The page says the key is not a valid ssh-ed25519 public key.');
    await submitSshKey(screen, 'Duplicate', existing);
    await expect(screen.getByText('SSH key already exists')).toBeVisible();

    expect(await sshKeys(api)).toEqual([added]);
  },
);
