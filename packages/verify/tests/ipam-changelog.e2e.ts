// Proves: an Owner's and an Admin's edits to an IPAM record show on its Changelog tab with the changed field, attributed to each of them.
// Setup: a fresh supplier org with an Admin teammate; the owner creates a VRF and each edits its description over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { AuthApi } from '../support/auth.js';
import { create, openTab, read, rejection, signInToLab, withIpamLab } from '../support/ipam.js';

async function userId(api: AuthApi): Promise<unknown> {
  const session = await read(api, '/auth/get-session');
  return typeof session.user === 'object' && session.user !== null && 'id' in session.user ? session.user.id : null;
}

test("an ipam record's changelog shows owner and admin edits", { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withIpamLab(async (lab) => {
    const admin = await lab.teammate('admin');
    const vrfId = await create(lab.api, '/ipam/vrfs', { name: lab.name('vrf') });
    expect((await rejection(lab.api, 'PATCH', `/ipam/vrfs/${vrfId}`, { description: 'owner edit' })).status).toBe(200);
    expect((await rejection(admin.api, 'PATCH', `/ipam/vrfs/${vrfId}`, { description: 'admin edit' })).status).toBe(
      200,
    );

    const changelog = await read(lab.api, `/ipam/changelog?tableName=Vrf&pk=${vrfId}`);
    const updates = Array.isArray(changelog.data)
      ? changelog.data.flatMap((entry: unknown) =>
          typeof entry === 'object' && entry !== null && 'action' in entry && entry.action === 'update' ? [entry] : [],
        )
      : [];
    expect(updates).toMatchObject([
      {
        actor: { id: await userId(admin.api) },
        changes: { description: { before: 'owner edit', after: 'admin edit' } },
      },
      { actor: { id: await userId(lab.api) }, changes: { description: { before: null, after: 'owner edit' } } },
    ]);

    await signInToLab(app, screen, admin.user.email);
    await app.open(`/ipam/vrfs/${vrfId}`);
    await openTab(screen, 'Changelog');
    const rows = screen.getByRole('main').getByRole('row');
    await expect(rows.filter({ hasText: /Updated\s*description/ })).toHaveCount(2, { timeout: 30_000 });
    await expect(rows.filter({ hasText: 'Created' })).toHaveCount(1);
    await agent.assert('The changelog lists the VRF being created and two later edits to its description.');
  });
});
