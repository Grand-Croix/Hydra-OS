// Proves: inviting a customer to a healthy server in Inventory sends the invite; the hub refuses a second invite on a server and an unhealthy server, by create or edit; an invited server can't be decommissioned.
// Setup: SQL-seeded unlisted servers in Inventory, one passing and one failing its burn-in; a fresh customer org's user as the invitee.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { z } from 'zod';
import { createMember } from '../support/account.js';
import { freshEmail, waitForEmailMatch } from '../support/auth.js';
import { ownerApi } from '../support/organizations.js';
import {
  decommissionStatus,
  inviteCustomer,
  moveInvite,
  openServerTab,
  readServer,
  signInAsOwner,
  withServer,
} from '../support/servers.js';

const ACTIVE_INVITE = 'This server already has an active reservation invite';
const UNHEALTHY = 'This server is unhealthy and cannot accept reservation invites';
const InviteBody = z.object({ id: z.string() });

test(
  'a supplier invites a customer to a server once, and the invite blocks decommissioning',
  { timeout: 300_000 },
  async ({ app, screen, browser }) => {
    await withServer({ label: 'invite', lifecycle: 'INVENTORY', healthy: true }, async (server) => {
      const { user } = await createMember('invitee');
      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, 'invite');
      await expect(screen.getByText(/not listed on the public marketplace/)).toBeVisible({ timeout: 30_000 });
      await screen.getByLabel('Email Address').fill(user.email);
      await screen.getByLabel('Device/Week').fill('168.00');
      await screen.getByRole('button', 'Create Invite').tap();
      await expect(browser).toHaveURL(new RegExp(`/dcim/servers/${server.id}$`), { timeout: 30_000 });
      await waitForEmailMatch(user.email, /device reservation/i, /reservation/i);

      const owner = await ownerApi();
      expect((await readServer(owner, server.id)).reservationInvite).not.toBeNull();
      const second = await inviteCustomer(owner, server.id, user.email);
      expect(second.status).toBe(409);
      expect(second.body).toMatchObject({ message: ACTIVE_INVITE });
      await withServer({ label: 'other', lifecycle: 'INVENTORY', healthy: true }, async (other) => {
        const otherInvite = await inviteCustomer(owner, other.id, freshEmail('invitee'));
        expect(otherInvite.status).toBe(201);
        const moved = await moveInvite(owner, InviteBody.parse(otherInvite.body).id, [server.id]);
        expect(moved.status).toBe(409);
        expect(moved.body).toMatchObject({ message: ACTIVE_INVITE });
      });

      await openServerTab(app, screen, server.id, 'settings');
      await expect(screen.getByText('Cannot decommission server with active reservation invite')).toBeVisible();
      await expect(screen.getByRole('button', 'Decommission Server')).toBeDisabled();
      expect(await decommissionStatus(owner, server.id)).toBe(400);
      expect((await readServer(owner, server.id)).deletedAt).toBeNull();

      await openServerTab(app, screen, server.id, 'invite');
      await expect(screen.getByRole('button', 'Delete Invite')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByLabel('Email Address')).toHaveValue(user.email);
    });
  },
);

test('an unhealthy server cannot take a reservation invite', { timeout: 240_000 }, async ({ app, screen }) => {
  await withServer({ label: 'unhealthy', lifecycle: 'INVENTORY', healthy: false }, async (server) => {
    await withServer({ label: 'healthy', lifecycle: 'INVENTORY', healthy: true }, async (healthy) => {
      const owner = await ownerApi();
      const refused = await inviteCustomer(owner, server.id, freshEmail('invitee'));
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ message: UNHEALTHY });
      expect((await readServer(owner, server.id)).reservationInvite).toBeNull();

      const invite = await inviteCustomer(owner, healthy.id, freshEmail('invitee'));
      expect(invite.status).toBe(201);
      const moved = await moveInvite(owner, InviteBody.parse(invite.body).id, [server.id]);
      expect(moved.status).toBe(409);
      expect(moved.body).toMatchObject({ message: UNHEALTHY });
      expect((await readServer(owner, server.id)).reservationInvite).toBeNull();

      await signInAsOwner(app, screen);
      await openServerTab(app, screen, server.id, 'invite');
      await expect(screen.getByText(/currently unhealthy and cannot accept reservation invites/)).toBeVisible({
        timeout: 30_000,
      });
      await expect(screen.getByRole('button', 'Create Invite')).toHaveCount(0);
    });
  });
});
