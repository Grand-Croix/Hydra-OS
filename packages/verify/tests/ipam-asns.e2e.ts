// Proves: an ASN can be created and deleted, lists its BGP sessions, can't be deleted while a session uses it, and must be 1–4294967295.
// Setup: a fresh supplier org; a random 32-bit private ASN and one BGP session on it are created over the API.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  create,
  expectRow,
  expectToast,
  freshAsn,
  idOf,
  openTab,
  rejection,
  remove,
  signInToLab,
  withIpamLab,
} from '../support/ipam.js';

test('an asn lists its sessions and is only deletable once unused', { timeout: 300_000 }, async ({ app, screen }) => {
  await withIpamLab(async (lab) => {
    const asn = freshAsn();
    const sessionName = lab.name('session');
    await signInToLab(app, screen, lab.owner.user.email);

    await app.open('/ipam/asns/create');
    await screen.getByLabel('ASN').fill(String(asn));
    await screen.getByRole('button', { name: 'Create ASN' }).tap();
    await expect(screen.getByText('ASN created')).toBeVisible({ timeout: 30_000 });
    const asnId = await idOf(lab.api, '/asns', 'asn', asn);
    const sessionId = await create(lab.api, '/bgp/sessions', { name: sessionName, localAsnId: asnId });

    await app.open(`/ipam/asns/${asnId}`);
    await openTab(screen, 'Sessions');
    await expectRow(screen, sessionName);

    await app.open(`/ipam/asns/${asnId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expectToast(screen, 'Cannot delete ASN: it is in use by 1 BGP session.');
    expect((await rejection(lab.api, 'GET', `/asns/${asnId}`)).status).toBe(200);

    await remove(lab.api, `/bgp/sessions/${sessionId}`);
    await app.open(`/ipam/asns/${asnId}/delete`);
    await screen
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .tap();
    await expect(screen.getByText('ASN deleted')).toBeVisible({ timeout: 30_000 });
    expect((await rejection(lab.api, 'GET', `/asns/${asnId}`)).status).toBe(404);

    expect((await rejection(lab.api, 'POST', '/asns', { asn: 0 })).status).toBe(400);
    expect((await rejection(lab.api, 'POST', '/asns', { asn: 4_294_967_296 })).status).toBe(400);
  });
});
