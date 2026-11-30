// Proves: Swap A/Z exchanges a circuit's two sides and keeps each termination, and it is refused unless both sides exist.
// Setup: a fresh Admin of "Hydra OS Org" with a fresh circuit whose A side ends in the zone; the circuit is removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { addTermination, getCircuit, SEEDED, side, withCircuit, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test('swap a/z exchanges the sides and needs both of them', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withOrgMember('operator', 'admin', async (admin) => {
    await withCircuit(admin.api, 'swap', async (circuit, ids) => {
      const a = await addTermination(admin.api, circuit.id, { termSide: 'A', zoneId: ids.zoneId });
      await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
      await app.open(`/circuits/circuits/${circuit.id}`);
      await expect(screen.getByRole('link', 'Edit termination A')).toBeVisible({ timeout: 30_000 });
      await expect(screen.getByRole('button', 'Swap A/Z')).toBeDisabled();
      expect(await statusOf(admin.api, 'POST', `/api/v1/circuits/circuits/${circuit.id}/terminations/swap`, {})).toBe(
        409,
      );

      const z = await addTermination(admin.api, circuit.id, { termSide: 'Z', providerNetworkId: ids.networkId });
      await app.open(`/circuits/circuits/${circuit.id}`);
      await screen.getByRole('button', 'Swap A/Z').tap();
      await expect(screen.getByText('Terminations swapped')).toBeVisible({ timeout: 30_000 });

      const swapped = await getCircuit(admin.api, circuit.id);
      expect(side(swapped, 'A')).toMatchObject({ id: z.id, providerNetworkId: ids.networkId });
      expect(side(swapped, 'Z')).toMatchObject({ id: a.id, zoneId: ids.zoneId });
      await agent.assert(
        `Termination A now ends on the provider network ${SEEDED.network} and Termination Z ends in the zone ${SEEDED.zone}.`,
      );
    });
  });
});
