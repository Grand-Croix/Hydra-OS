// Proves: deleting an SSH key removes it from the key list and from the deploy form's key picker.
// Setup: creates a fresh user with its own organization and two keys added over the API each run.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addSshKey,
  createMember,
  deleteSshKeyFromList,
  freshSshKey,
  openSshKeyPicker,
  rentableGpuServer,
  sshKeyRow,
  sshKeys,
} from '../support/account.js';
import { signIn } from '../support/auth.js';
import { expectAppShell, openAccountMenu } from '../support/organizations.js';

test(
  'a deleted ssh key leaves the key list and the deploy form key picker',
  { timeout: 360_000 },
  async ({ app, agent, screen, browser }) => {
    const { user, api } = await createMember('ssh-delete');
    const kept = await addSshKey(api, 'Work laptop', freshSshKey('ssh-ed25519'));
    await addSshKey(api, 'Old laptop', freshSshKey('ecdsa-sha2-nistp256'));
    const server = await rentableGpuServer(api);
    await signIn(app, screen, user.email, secrets.get('test-password'));
    await expectAppShell(screen);

    await app.open(`/inventory/${server.id}`);
    await openSshKeyPicker(screen);
    await expect(screen.getByRole('option', /Old laptop/)).toBeVisible();
    await expect(screen.getByRole('option', /Work laptop/)).toBeVisible();
    await screen.getByRole('listbox').press('Escape');

    await openAccountMenu(screen);
    await screen.getByRole('menuitem', 'Account Settings').tap();
    await screen.getByRole('tab', 'SSH Keys').tap();
    await deleteSshKeyFromList(screen, 'Old laptop');
    await expect(sshKeyRow(screen, 'Old laptop')).toHaveCount(0);
    await expect(sshKeyRow(screen, 'Work laptop')).toBeVisible();
    expect(await sshKeys(api)).toEqual([kept]);

    await agent.act(
      `Open Servers Available from the sidebar, open the ${server.gpuModel} servers and choose Rent Now on ${server.name}. Stop on its deploy form.`,
    );
    await expect(browser).toHaveURL(new RegExp(`/inventory/${server.id}$`), { timeout: 30_000 });
    await openSshKeyPicker(screen);
    await expect(screen.getByRole('option', /Work laptop/)).toBeVisible();
    await expect(screen.getByRole('option', /Old laptop/)).toHaveCount(0);
  },
);
