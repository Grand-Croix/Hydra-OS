// Proves: a PDU's Overview shows each inlet's allocated draw against its maximum.
// Setup: a SQL-seeded PDU whose 5,000 W inlet feeds an outlet cabled to a switch power port allocating 300 W.
import { test } from '@e2e-dev/web';
import { credentials, expect } from 'e2e';
import { detailPath, withDeviceLab } from '../support/devices.js';
import { signInToApp } from '../support/team.js';

test("a PDU's overview shows its power utilization per inlet", { timeout: 240_000 }, async ({ app, agent, screen }) => {
  await withDeviceLab(async (lab) => {
    const owner = credentials.user('owner');
    await signInToApp(app, screen, owner.username, owner.password);

    await app.open(detailPath('pdu', lab.devices.pdu.active.id));
    const main = screen.getByRole('main');
    await expect(main.getByText('Power utilization', { exact: true })).toBeVisible({ timeout: 30_000 });
    const inlet = main.getByRole('row').filter({ hasText: lab.power.inlet });
    await expect(inlet).toBeVisible({ timeout: 30_000 });
    await expect(inlet).toContainText('300 W');
    await expect(inlet).toContainText('4,700 W');
    await expect(inlet).toContainText('6%');
    await agent.assert(
      'The Power utilization card shows the INPUT inlet feeding one outlet with 300 W allocated, 4,700 W available and 6% used.',
    );
  });
});
