// Proves: the Connections page lists every cable and the interface, console and power pairs on their own tabs, with each power feed's side.
// Setup: a fresh supplier lab with one interface cable, one console cable and two power cables fed from the A and B sides.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createCable, createPort, row, withCablingLab } from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test('the connections tabs list each kind of connected pair', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withCablingLab(async (lab) => {
    const { api } = lab.owner;
    const { switchA, switchB, pdu } = lab.devices;
    const network = await createCable(
      api,
      await createPort(api, 'interface', switchA),
      await createPort(api, 'interface', switchB),
    );
    const serial = await createCable(
      api,
      await createPort(api, 'consolePort', switchA),
      await createPort(api, 'consoleServerPort', switchB),
    );
    const feeds = [];
    for (const side of ['A', 'B']) {
      const inlet = await createPort(api, 'powerPort', pdu, { description: `Feed ${side}` });
      const outlet = await createPort(api, 'powerOutlet', pdu, { powerPortId: inlet.id });
      feeds.push({ side, cable: await createCable(api, await createPort(api, 'powerPort', switchA), outlet) });
    }
    await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

    await app.open('/dcim/connections');
    await expect(screen.getByRole('tab', 'Cables')).toBeVisible({ timeout: 30_000 });
    for (const cable of [network, serial, ...feeds.map((feed) => feed.cable)]) {
      await expect(row(screen, cable.label)).toBeVisible({ timeout: 30_000 });
    }

    await screen.getByRole('tab', 'Interface Connections').tap();
    await expect(row(screen, network.label)).toContainText(switchB.name, { timeout: 30_000 });
    await expect(screen.getByRole('row')).toHaveCount(2);

    await screen.getByRole('tab', 'Console Connections').tap();
    await expect(row(screen, serial.label)).toContainText(switchB.name, { timeout: 30_000 });
    await expect(screen.getByRole('row')).toHaveCount(2);

    await screen.getByRole('tab', 'Power Connections').tap();
    for (const feed of feeds) {
      await expect(row(screen, feed.cable.label)).toContainText(new RegExp(`Feed ${feed.side}`, 'i'), {
        timeout: 30_000,
      });
    }
    await agent.assert(
      `The power connections table shows ${switchA.name} fed by ${pdu.name} on both the A and the B side.`,
    );
  });
});
