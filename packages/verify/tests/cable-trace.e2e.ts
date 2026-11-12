// Proves: tracing a port walks through patch-panel front and rear ports to the far end, and across a circuit from its A side to its Z side.
// Setup: a fresh supplier lab with switch A cabled through two patch panels to switch B, and through a new circuit to switch B again.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  createCable,
  createCircuit,
  createPatchPair,
  createPort,
  hopNames,
  trace,
  tracePage,
  withCablingLab,
} from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test(
  'a trace follows patch panels and circuits to the far end',
  { timeout: 300_000 },
  async ({ app, agent, screen }) => {
    await withCablingLab(async (lab) => {
      const { api } = lab.owner;
      const { switchA, switchB, panelA, panelB } = lab.devices;
      const start = await createPort(api, 'interface', switchA);
      const end = await createPort(api, 'interface', switchB);
      const near = await createPatchPair(api, panelA);
      const far = await createPatchPair(api, panelB);
      await createCable(api, start, near.front);
      await createCable(api, near.rear, far.rear);
      await createCable(api, far.front, end);

      const circuit = await createCircuit(api);
      const transit = await createPort(api, 'interface', switchA);
      const handoff = await createPort(api, 'interface', switchB);
      await createCable(api, transit, circuit.a);
      await createCable(api, circuit.z, handoff);

      const patched = await trace(api, start);
      expect(patched.complete).toBe(true);
      expect(hopNames(patched)).toEqual([
        start.name,
        near.front.name,
        near.rear.name,
        far.rear.name,
        far.front.name,
        end.name,
      ]);
      const crossed = await trace(api, transit);
      expect(crossed.complete).toBe(true);
      expect(hopNames(crossed)).toEqual([transit.name, 'Side A', 'Side Z', handoff.name]);
      await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

      await app.open(tracePage(start));
      await expect(screen.getByText('Trace completed')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByText('Segments 3')).toBeVisible();
      await agent.assert(
        `The trace runs from ${start.name} on ${switchA.name} through ${panelA.name} and ${panelB.name} to ${end.name} on ${switchB.name}.`,
      );

      await app.open(tracePage(transit));
      await expect(screen.getByText('Trace completed')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('link', circuit.cid).first()).toBeVisible();
      await expect(screen.getByRole('link', handoff.name)).toBeVisible();
    });
  },
);
