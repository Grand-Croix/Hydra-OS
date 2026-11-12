// Proves: a Member of a supplier can create a zone but can't rename it, edit its addresses or contacts, or rotate its credential, in the UI or the API.
// Setup: a fresh user joins the seeded supplier as a Member and creates a zone, which the owner deletes; the membership is removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createUser } from '../support/auth.js';
import { ownerApi, setActiveOrganization, withSupplierMembership } from '../support/organizations.js';
import { signInToApp, statusOf } from '../support/team.js';
import { AUSTIN, contactInput, createZone, deleteZone, readZone, zoneContacts, zoneRow } from '../support/zones.js';

test(
  'a member can create a zone but cannot rename it, edit its addresses or contacts, or rotate its credential',
  { timeout: 360_000 },
  async ({ app, agent, screen }) => {
    const { user, api } = await createUser();
    await withSupplierMembership(api, user.email, async (supplier) => {
      await setActiveOrganization(api, supplier.id);
      const zone = await createZone(api, 'member');
      try {
        const [contact] = await zoneContacts(api, zone.id);
        if (!contact) throw new Error('the member zone has no contact');
        const path = `/api/v1/zones/${zone.id}`;
        expect({
          rename: await statusOf(api, 'PATCH', `${path}/name`, { name: 'verify-hijacked' }),
          primaryAddress: await statusOf(api, 'PATCH', `${path}/primary-address`, AUSTIN),
          shippingAddress: await statusOf(api, 'PATCH', `${path}/shipping-address`, AUSTIN),
          addContact: await statusOf(api, 'POST', `${path}/contacts`, contactInput('Hijack Main', 'Main')),
          editContact: await statusOf(api, 'PUT', `${path}/contacts/${contact.id}`, contactInput('Hijack', 'Main')),
          deleteContact: await statusOf(api, 'DELETE', `${path}/contacts/${contact.id}`),
          rotate: await statusOf(api, 'POST', `${path}/redis-credential/rotate`, {}),
        }).toEqual({
          rename: 403,
          primaryAddress: 403,
          shippingAddress: 403,
          addContact: 403,
          editContact: 403,
          deleteContact: 403,
          rotate: 403,
        });
        expect((await readZone(api, zone.id)).name).toBe(zone.name);

        await signInToApp(app, screen, user.email, secrets.get('test-password'));
        await app.open('/dcim/zones');
        await expect(screen.getByRole('link', 'Create Zone').first()).toBeVisible({ timeout: 30_000 });
        await zoneRow(screen, zone.name).getByText('Austin, TX, US').tap({ timeout: 30_000 });
        await expect(screen.getByRole('dialog')).toContainText(zone.name, { timeout: 30_000 });
        await expect(screen.getByRole('dialog').getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
        await app.open(`/dcim/zones/${zone.id}`);
        await expect(screen.getByRole('heading', zone.name)).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByText('Primary Address')).toBeVisible();
        await expect(screen.getByRole('link', { name: /^Edit/ })).toHaveCount(0);
        await agent.assert('The zone overview shows its addresses with no Edit actions.');

        await app.open(`/dcim/zones/${zone.id}/contacts`);
        await expect(screen.getByRole('row').filter({ hasText: contact.name })).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Create Contact')).toHaveCount(0);
        await expect(screen.getByRole('button', `Actions for ${contact.name}`)).toHaveCount(0);

        await app.open(`/dcim/zones/${zone.id}/access`);
        await expect(screen.getByText('Redis Credential')).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('button', 'Rotate credential')).toHaveCount(0);
        await expect(screen.getByRole('button', 'Mint registration token')).toHaveCount(0);
      } finally {
        await deleteZone(await ownerApi(), zone.id);
      }
    });
  },
);
