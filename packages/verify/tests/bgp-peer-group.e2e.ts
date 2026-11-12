// Proves: a new peer group can be set on a session, lists that session on its Sessions tab, and can't be deleted while in use.
// Setup: seeded owner in the supplier org with one run-unique session; the group is created and assigned through the app.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { pick, sessionRow, signInAsSupplier, withBgpLab } from '../support/bgp.js';

test(
  'a peer group set on a session lists it and refuses deletion while in use',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    await withBgpLab(async (lab) => {
      const name = lab.name('group');
      const session = await lab.createSession('grouped');

      await signInAsSupplier(app, screen);
      await app.open('/bgp/peer-groups/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByLabel('Description').fill('eBGP to a verification upstream');
      await screen.getByRole('button', 'Create Peer Group').tap();
      await expect(browser).toHaveURL(/\/bgp\/peer-groups\/[0-9a-f-]{36}/, { timeout: 30_000 });
      const group = await lab.named('peer-groups', name);
      if (!group) throw new Error(`the peer group ${name} was not created`);

      await app.open(`/bgp/sessions/${session.id}/edit`);
      await pick(screen, screen.getByRole('combobox', 'Peer group'), name, name);
      await screen.getByRole('button', 'Save Changes').tap();
      await expect(screen.getByText('BGP session updated')).toBeVisible({ timeout: 30_000 });
      expect(await lab.session(session.id)).toMatchObject({ peerGroupId: group.id });

      await app.open(`/bgp/peer-groups/${group.id}/sessions`);
      await expect(sessionRow(screen, session.name)).toBeVisible({ timeout: 30_000 });
      await agent.assert(`The Sessions tab of ${name} lists ${session.name} and no other session.`);

      await app.open(`/bgp/peer-groups/${group.id}/delete`);
      await screen.getByRole('button', 'Delete Peer Group').tap();
      await expect(screen.getByText('Cannot delete BGP peer group: it is in use by 1 session.')).toBeVisible({
        timeout: 30_000,
      });
      expect(await lab.named('peer-groups', name)).toMatchObject({ id: group.id });
    });
  },
);
