// Proves: adding a zone contact works, the last remaining contact of a type can't be deleted, and one of several can.
// Setup: the seeded owner on a fresh zone with one Main and one Technical contact, deleted afterwards.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { signIn } from '../support/auth.js';
import { expectAppShell } from '../support/organizations.js';
import { chooseOption } from '../support/team.js';
import { contactInput, fillContact, withZone, zoneContacts } from '../support/zones.js';

test(
  'contacts can be added, and only the last contact of a type is protected from deletion',
  { timeout: 300_000 },
  async ({ app, agent, screen, browser }) => {
    const contacts = [contactInput('Morgan Main', 'Main', true), contactInput('Riley Tech', 'Technical')];
    await withZone(
      'contacts',
      async (zone, owner) => {
        const login = credentials.user('owner');
        await signIn(app, screen, login.username, login.password);
        await expectAppShell(screen);
        await app.open(`/dcim/zones/${zone.id}/contacts`);

        await screen.getByRole('link', 'Create Contact').tap({ timeout: 30_000 });
        const dialog = screen.getByRole('dialog', 'Add New Contact');
        await fillContact(dialog, 'Casey Second');
        await chooseOption(screen, dialog.getByRole('combobox', 'Contact Type'), 'Technical');
        await dialog.getByRole('button', 'Add Contact').tap();
        await expect(browser).toHaveURL(new RegExp(`/dcim/zones/${zone.id}/contacts/?$`), { timeout: 30_000 });
        await expect(screen.getByRole('row').filter({ hasText: 'Casey Second' })).toContainText('Technical');

        await screen.getByRole('button', 'Actions for Morgan Main').tap();
        await screen.getByRole('menuitem', 'Delete Contact').tap();
        await screen.getByRole('alertdialog').getByRole('button', 'Delete Contact').tap();
        await expect(screen.getByText('Cannot delete the last Main contact')).toBeVisible({ timeout: 30_000 });
        await agent.assert('Deleting the only Main contact is refused with a message.');
        await screen.getByRole('alertdialog').getByRole('button', 'Cancel').tap();

        await screen.getByRole('button', 'Actions for Riley Tech').tap();
        await screen.getByRole('menuitem', 'Delete Contact').tap();
        await screen.getByRole('alertdialog').getByRole('button', 'Delete Contact').tap();
        await expect(screen.getByRole('row').filter({ hasText: 'Riley Tech' })).toHaveCount(0, { timeout: 30_000 });

        const names = (await zoneContacts(owner, zone.id)).map((contact) => contact.name).sort();
        expect(names).toEqual(['Casey Second', 'Morgan Main']);
      },
      contacts,
    );
  },
);
