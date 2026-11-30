// Proves: an Admin adds an A side ending in a zone and a Z side ending on a provider network, edits and deletes them, and a second termination on a side is refused.
// Setup: a fresh Admin of "Hydra OS Org" with a fresh circuit that has no terminations; the circuit is removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { getCircuit, pickOption, SEEDED, side, withCircuit, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test(
  'an admin adds, edits and deletes both terminations of a circuit',
  { timeout: 420_000 },
  async ({ app, agent, screen }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      await withCircuit(admin.api, 'sides', async (circuit, ids) => {
        await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
        await app.open(`/circuits/circuits/${circuit.id}`);

        await screen.getByRole('link', 'Add termination A').tap();
        await pickOption(screen, 'Zone', SEEDED.zone);
        await screen.getByRole('button', 'Add Termination').tap();
        await expect(screen.getByRole('link', 'Edit termination A')).toBeVisible({ timeout: 30_000 });

        await screen.getByRole('link', 'Add termination Z').tap();
        await pickOption(screen, 'Provider network', SEEDED.network);
        await screen.getByRole('button', 'Add Termination').tap();
        await expect(screen.getByRole('link', 'Edit termination Z')).toBeVisible({ timeout: 30_000 });
        await agent.assert(
          `Termination A ends in the zone ${SEEDED.zone} and Termination Z ends on the provider network ${SEEDED.network}.`,
        );

        const added = await getCircuit(admin.api, circuit.id);
        expect(side(added, 'A').zoneId).toBe(ids.zoneId);
        expect(side(added, 'Z').providerNetworkId).toBe(ids.networkId);
        await expect(screen.getByRole('link', /^Add termination/)).toHaveCount(0);
        expect(
          await statusOf(admin.api, 'POST', `/api/v1/circuits/circuits/${circuit.id}/terminations`, {
            termSide: 'A',
            zoneId: ids.zoneId,
          }),
        ).toBe(409);

        await screen.getByRole('link', 'Edit termination A').tap();
        await screen.getByLabel('Cross-connect ID').fill('XC-VERIFY-A');
        await screen.getByRole('button', 'Save Changes').tap();
        await expect(screen.getByText('XC-VERIFY-A')).toBeVisible({ timeout: 30_000 });
        expect(side(await getCircuit(admin.api, circuit.id), 'A').xconnectId).toBe('XC-VERIFY-A');

        await screen.getByRole('link', 'Delete termination Z').tap();
        await screen.getByRole('button', 'Delete Termination').tap();
        await expect(screen.getByRole('link', 'Add termination Z')).toBeVisible({ timeout: 30_000 });
        await screen.getByRole('link', 'Delete termination A').tap();
        await screen.getByRole('button', 'Delete Termination').tap();
        await expect(screen.getByRole('link', 'Add termination A')).toBeVisible({ timeout: 30_000 });
        expect((await getCircuit(admin.api, circuit.id)).terminations).toEqual([]);
      });
    });
  },
);
