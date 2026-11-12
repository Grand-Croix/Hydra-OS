// Proves: a prefix list's Sessions tab shows each session using it inbound, outbound or both, and a list in use can't be deleted.
// Setup: a run-unique prefix list used by three run-unique sessions, plus one session using a different list.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { sessionRow, signInAsSupplier, withBgpLab } from '../support/bgp.js';

test(
  'a prefix list lists the sessions using it and refuses deletion while in use',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withBgpLab(async (lab) => {
      const list = await lab.createPrefixList('used');
      const other = await lab.createPrefixList('other');
      const inbound = await lab.createSession('inbound', { prefixListInId: list.id });
      const outbound = await lab.createSession('outbound', { prefixListOutId: list.id, prefixListInId: other.id });
      const both = await lab.createSession('both', { prefixListInId: list.id, prefixListOutId: list.id });
      const unrelated = await lab.createSession('unrelated', { prefixListOutId: other.id });

      await signInAsSupplier(app, screen);
      await app.open(`/bgp/prefix-lists/${list.id}/sessions`);
      await expect(sessionRow(screen, inbound.name)).toContainText(/—\s*In$/i, { timeout: 30_000 });
      await expect(sessionRow(screen, outbound.name)).toContainText(/—\s*Out$/i);
      await expect(sessionRow(screen, both.name)).toContainText(/—\s*In \+ Out$/i);
      await expect(sessionRow(screen, unrelated.name)).toHaveCount(0);
      await agent.assert(
        `The Sessions tab lists ${inbound.name} as In, ${outbound.name} as Out and ${both.name} as In + Out, and the header counts 3 sessions.`,
      );

      await app.open(`/bgp/prefix-lists/${list.id}/delete`);
      await screen.getByRole('button', 'Delete Prefix List').tap();
      await expect(screen.getByText('Cannot delete prefix list: it is in use by 3 BGP sessions.')).toBeVisible({
        timeout: 30_000,
      });
      expect(await lab.prefixList(list.id)).toMatchObject({ id: list.id });
    });
  },
);
