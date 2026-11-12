// Proves: the interface, console, console server, power port, power outlet, front and rear port lists each list the organization's ports.
// Setup: a fresh supplier lab with one port of each kind created over the API.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { onePortOfEach, PORT_KIND_NAMES, PORT_KINDS, withCablingLab } from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test('each port list shows the ports of its kind', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withCablingLab(async (lab) => {
    const ports = await onePortOfEach(lab);
    await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

    for (const kind of PORT_KIND_NAMES) {
      await app.open(PORT_KINDS[kind].page);
      await expect(screen.getByRole('heading', PORT_KINDS[kind].title)).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', ports[kind].name)).toBeVisible({ timeout: 30_000 });
    }
    await agent.assert(
      `The rear ports list shows ${ports.rearPort.name} on ${lab.devices.panelA.name} with one front port.`,
    );
  });
});
