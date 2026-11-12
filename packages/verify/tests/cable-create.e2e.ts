// Proves: a cable created from the Cables page is listed there and shows on both ports' connection cards.
// Setup: a fresh supplier lab with a free interface on each of two switches.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  cablesNamed,
  chooseTermination,
  createPort,
  freshName,
  portPage,
  row,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'a cable created from the cables page joins both ports',
  { timeout: 300_000 },
  async ({ app, agent, browser, screen }) => {
    await withCablingLab(async (lab) => {
      const { switchA, switchB } = lab.devices;
      const a = await createPort(lab.owner.api, 'interface', switchA);
      const b = await createPort(lab.owner.api, 'interface', switchB);
      const label = freshName('uplink');
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open('/dcim/cables');
      await screen.getByRole('link', 'Create Cable').tap();
      await screen.getByLabel('Label').fill(label);
      await chooseTermination(screen, 0, switchA, a);
      await chooseTermination(screen, 1, switchB, b);
      await screen.getByRole('button', 'Create Cable').tap();
      await expect(browser).toHaveURL(/\/dcim\/cables$/, { timeout: 30_000 });
      await expect(row(screen, label)).toContainText(a.name, { timeout: 30_000 });
      await expect(row(screen, label)).toContainText(b.name);

      const [cable] = await cablesNamed(lab.owner.api, label);
      expect(cable?.aTermination?.port.id).toBe(a.id);
      expect(cable?.bTermination?.port.id).toBe(b.id);

      for (const { port, far } of [
        { port: a, far: b },
        { port: b, far: a },
      ]) {
        await app.open(portPage(port));
        await expect(screen.getByRole('link', label)).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', far.name)).toBeVisible();
      }
      await agent.assert(`The connection card shows ${b.name} cabled to ${a.name} on ${switchA.name} over ${label}.`);
    });
  },
);
