// Proves: a new prefix list's rules are added, edited and deleted on its page, listed in sequence order, and a taken sequence is refused.
// Setup: seeded owner in the supplier org; the IPv4 list and its rules are created through the app under a run-unique name.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fillRule, ruleSequences, signInAsSupplier, withBgpLab } from '../support/bgp.js';

const TAKEN = 'Rule sequence must be unique within the prefix list';

test(
  'prefix list rules are added, edited and deleted in sequence order and a taken sequence is refused',
  { timeout: 420_000 },
  async ({ app, agent, screen, browser }) => {
    await withBgpLab(async (lab) => {
      const name = lab.name('list');

      await signInAsSupplier(app, screen);
      await app.open('/bgp/prefix-lists/create');
      await screen.getByLabel('Name').fill(name);
      await screen.getByRole('combobox', 'Address family').tap();
      await screen.getByRole('option', 'IPv4').tap();
      await screen.getByRole('button', 'Create Prefix List').tap();
      await expect(browser).toHaveURL(/\/bgp\/prefix-lists\/[0-9a-f-]{36}/, { timeout: 30_000 });
      const created = await lab.named('prefix-lists', name);
      if (!created) throw new Error(`the prefix list ${name} was not created`);

      for (const rule of [
        { sequence: 20, prefix: '10.20.0.0/16', ge: '24', le: '28' },
        { sequence: 10, prefix: '10.10.0.0/16', ge: '', le: '' },
      ]) {
        await screen.getByRole('link', 'Add Rule').tap();
        await fillRule(screen, rule);
        await screen.getByRole('dialog').getByRole('button', 'Add Rule').tap();
        await expect(screen.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
      }
      expect(await ruleSequences(screen)).toEqual(['10', '20']);

      await screen.getByRole('link', 'Edit rule 20').tap();
      await fillRule(screen, { sequence: 5, le: '32' });
      await screen.getByRole('dialog').getByRole('combobox', 'Action').tap();
      await screen.getByRole('option', 'Deny').tap();
      await screen.getByRole('dialog').getByRole('button', 'Save Changes').tap();
      await expect(screen.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 });
      expect(await ruleSequences(screen)).toEqual(['5', '10']);

      await screen.getByRole('link', 'Add Rule').tap();
      await fillRule(screen, { sequence: 10, prefix: '10.30.0.0/16' });
      await screen.getByRole('dialog').getByRole('button', 'Add Rule').tap();
      await expect(screen.getByText(TAKEN)).toBeVisible({ timeout: 30_000 });
      await screen.getByRole('dialog').getByRole('button', 'Cancel').tap();

      await screen.getByRole('link', 'Delete rule 10').tap();
      await screen.getByRole('button', 'Delete Rule').tap();
      await expect(screen.getByRole('alertdialog')).toHaveCount(0, { timeout: 30_000 });
      expect(await ruleSequences(screen)).toEqual(['5']);
      await agent.assert('The rules table has one deny rule 5 for 10.20.0.0/16 with GE 24 and LE 32.');

      expect((await lab.prefixList(created.id))?.rules).toMatchObject([
        { sequence: 5, action: 'deny', prefix: '10.20.0.0/16', ge: 24, le: 32 },
      ]);
    });
  },
);
