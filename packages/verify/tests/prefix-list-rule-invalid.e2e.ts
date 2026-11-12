// Proves: a rule with a bad prefix (not CIDR, host bits set, wrong family) or bad ge/le (out of range, out of order) is refused with a clear message.
// Setup: a run-unique IPv4 prefix list with one valid rule; the form and the API are each tried with the same bad rules.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { fillRule, ruleSequences, signInAsSupplier, withBgpLab } from '../support/bgp.js';

const INVALID = [
  { prefix: '10.0.0.0/33', ge: '', le: '', message: 'Prefix must be valid CIDR notation' },
  { prefix: '10.0.0.1/24', ge: '', le: '', message: 'Prefix must be a network address (no host bits set)' },
  { prefix: '2001:db8::/32', ge: '', le: '', message: 'Prefix must use the ipv4 address family' },
  { prefix: '10.0.0.0/24', ge: '16', le: '', message: 'ge must be greater than or equal to the prefix length' },
  { prefix: '10.0.0.0/24', ge: '', le: '33', message: 'le cannot exceed 32' },
  { prefix: '10.0.0.0/24', ge: '28', le: '26', message: 'ge must be less than or equal to le' },
];

test(
  'an invalid prefix list rule is refused with a clear message',
  { timeout: 420_000 },
  async ({ app, agent, screen }) => {
    await withBgpLab(async (lab) => {
      const list = await lab.createPrefixList('invalid');
      const kept = await lab.createRule(list.id, { sequence: 10, prefix: '10.0.0.0/24' });

      await signInAsSupplier(app, screen);
      await app.open(`/bgp/prefix-lists/${list.id}/rules/create`);
      for (const rule of INVALID) {
        await fillRule(screen, { sequence: 20, ...rule });
        await screen.getByRole('dialog').getByRole('button', 'Add Rule').tap();
        await expect(screen.getByRole('dialog').getByText(rule.message)).toBeVisible({ timeout: 30_000 });
      }
      await agent.assert('The add-rule dialog is still open and shows that ge must be less than or equal to le.');
      await screen.getByRole('dialog').getByRole('button', 'Cancel').tap();
      expect(await ruleSequences(screen)).toEqual(['10']);

      for (const rule of INVALID) {
        const body = {
          prefixListId: list.id,
          action: 'permit',
          sequence: 20,
          prefix: rule.prefix,
          ge: rule.ge ? Number(rule.ge) : null,
          le: rule.le ? Number(rule.le) : null,
        };
        const refused = await lab.refusal('POST', '/api/v1/bgp/prefix-list-rules', body);
        expect(refused.status, rule.prefix).toBe(400);
        expect(refused.message, rule.prefix).toContain(rule.message);
      }
      const update = await lab.refusal('PATCH', `/api/v1/bgp/prefix-list-rules/${kept.id}`, { ge: 16 });
      expect(update).toEqual({ status: 400, message: 'ge must be greater than or equal to the prefix length' });
      expect((await lab.prefixList(list.id))?.rules).toMatchObject([{ sequence: 10, prefix: '10.0.0.0/24', ge: null }]);
    });
  },
);
