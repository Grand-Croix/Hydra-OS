// Proves: a cable joining two interfaces of different types is flagged as a type mismatch in the cables list and a matching pair is not.
// Setup: a fresh supplier lab with a 25G-to-25G cable and a 25G-to-400G cable.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { createCable, createPort, readCable, row, withCablingLab } from '../support/cabling.js';
import { signInToApp } from '../support/team.js';

test('the cables list flags a cable between mismatched interfaces', { timeout: 240_000 }, async ({ app, screen }) => {
  await withCablingLab(async (lab) => {
    const { api } = lab.owner;
    const { switchA, switchB } = lab.devices;
    const matched = await createCable(
      api,
      await createPort(api, 'interface', switchA),
      await createPort(api, 'interface', switchB),
    );
    const mismatched = await createCable(
      api,
      await createPort(api, 'interface', switchA),
      await createPort(api, 'interface', switchB, { type: 'ETHERNET_400G' }),
    );
    expect((await readCable(api, matched.id)).typeMismatch).toBe(false);
    expect((await readCable(api, mismatched.id)).typeMismatch).toBe(true);
    await signInToApp(app, screen, lab.owner.user.email, secrets.get('test-password'));

    await app.open('/dcim/cables');
    await expect(row(screen, mismatched.label).getByRole('img', 'Type mismatch')).toBeVisible({ timeout: 30_000 });
    await expect(row(screen, matched.label)).toBeVisible();
    await expect(row(screen, matched.label).getByRole('img', 'Type mismatch')).toHaveCount(0);
  });
});
