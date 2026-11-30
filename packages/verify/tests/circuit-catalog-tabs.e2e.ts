// Proves: a provider's Networks and Circuits tabs and a circuit type's Circuits tab list their children.
// Setup: a fresh Admin of "Hydra OS Org" reading the seeded provider, network, type and circuit (55-dcim.py).
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { catalog, SEEDED, withOrgMember } from '../support/circuits.js';
import { signInToApp } from '../support/team.js';

test(
  "a provider's and a circuit type's tabs list their networks and circuits",
  { timeout: 240_000 },
  async ({ app, agent, screen }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      const ids = await catalog(admin.api);
      await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));

      await app.open(`/circuits/providers/${ids.providerId}/networks`);
      await expect(screen.getByRole('link', SEEDED.network)).toBeVisible({ timeout: 30_000 });
      await app.open(`/circuits/providers/${ids.providerId}/circuits`);
      await expect(screen.getByRole('link', SEEDED.circuit)).toBeVisible({ timeout: 30_000 });
      await app.open(`/circuits/circuit-types/${ids.typeId}/circuits`);
      await expect(screen.getByRole('link', SEEDED.circuit)).toBeVisible({ timeout: 30_000 });
      await agent.assert(`The ${SEEDED.type} circuit type's Circuits tab lists ${SEEDED.circuit}.`);
    });
  },
);
