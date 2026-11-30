// Proves: a cable from a device port to a circuit termination, made through Create cable, shows on the circuit's Overview; a cabled side can't be deleted or moved onto a provider network, and a side on a provider network can't be cabled.
// Setup: a fresh Admin of "Hydra OS Org", a fresh circuit (A in the zone, Z on the seeded network) and two fresh interfaces on sim-tor-1, all removed afterwards.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import {
  addTermination,
  getCircuit,
  pickOption,
  SEEDED,
  side,
  withCircuit,
  withInterface,
  withOrgMember,
} from '../support/circuits.js';
import { chooseOption, signInToApp, statusOf } from '../support/team.js';

test(
  'a cabled circuit termination shows its cable and keeps the cabling rules',
  { timeout: 420_000 },
  async ({ app, agent, screen }) => {
    await withOrgMember('operator', 'admin', async (admin) => {
      await withCircuit(admin.api, 'cable', async (circuit, ids) => {
        const a = await addTermination(admin.api, circuit.id, { termSide: 'A', zoneId: ids.zoneId });
        const z = await addTermination(admin.api, circuit.id, { termSide: 'Z', providerNetworkId: ids.networkId });
        await withInterface(admin.api, ids.deviceId, async (port) => {
          await withInterface(admin.api, ids.deviceId, async (spare) => {
            await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
            await app.open(`/circuits/circuits/${circuit.id}`);
            await expect(screen.getByText('Not cabled (provider network)')).toBeVisible({ timeout: 30_000 });
            await expect(screen.getByRole('button', 'Connection actions')).toHaveCount(1);
            await screen.getByRole('button', 'Connection actions').tap();
            await screen.getByRole('menuitem', 'Connect').tap();

            await chooseOption(screen, screen.getByRole('combobox', 'Port type').last(), 'Interface');
            await pickOption(screen, 'Device', SEEDED.device);
            await pickOption(screen, 'Port', port.name);
            await screen.getByRole('button', 'Create Cable').tap();
            await expect(screen.getByText('Cable created')).toBeVisible({ timeout: 30_000 });

            await app.open(`/circuits/circuits/${circuit.id}`);
            await expect(screen.getByRole('link', port.name)).toBeVisible({ timeout: 30_000 });
            await agent.assert(
              `Termination A shows a cable to port ${port.name}, and Termination Z says it is not cabled because it ends on a provider network.`,
            );
            expect(side(await getCircuit(admin.api, circuit.id), 'A').cable).not.toBeNull();

            await screen.getByRole('link', 'Delete termination A').tap();
            await screen.getByRole('button', 'Delete Termination').tap();
            await expect(screen.getByText('Cannot delete a circuit termination with a cable attached')).toBeVisible({
              timeout: 30_000,
            });
            const termination = `/api/v1/circuits/circuits/${circuit.id}/terminations/${a.id}`;
            expect(await statusOf(admin.api, 'DELETE', termination, {})).toBe(409);
            expect(
              await statusOf(admin.api, 'PATCH', termination, { zoneId: null, providerNetworkId: ids.networkId }),
            ).toBe(400);
            expect(side(await getCircuit(admin.api, circuit.id), 'A').zoneId).toBe(ids.zoneId);

            const toNetworkSide = {
              aTermination: { type: 'CIRCUIT_TERMINATION', id: z.id },
              bTermination: { type: 'INTERFACE', id: spare.id },
            };
            expect(await statusOf(admin.api, 'POST', '/api/v1/dcim/cables', toNetworkSide)).toBe(400);
          });
        });
      });
    });
  },
);
