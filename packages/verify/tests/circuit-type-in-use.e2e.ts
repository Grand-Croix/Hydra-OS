// Proves: a circuit type that a circuit uses can't be deleted, in the app or through the API.
// Setup: a fresh Admin of "Hydra OS Org" with a fresh circuit type and one circuit of that type.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { freshName, slugOf, withCatalogRecord, withCircuit, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test('a circuit type in use cannot be deleted', { timeout: 240_000 }, async ({ app, agent, screen }) => {
  await withOrgMember('operator', 'admin', async (admin) => {
    const type = freshName('type');
    await withCatalogRecord(
      admin.api,
      '/api/v1/circuits/circuit-types',
      { name: type, slug: slugOf(type) },
      async (typeId) => {
        await withCircuit(
          admin.api,
          'in-use',
          async (circuit) => {
            expect(await statusOf(admin.api, 'DELETE', `/api/v1/circuits/circuit-types/${typeId}`, {})).toBe(409);

            await signInToApp(app, screen, admin.user.email, secrets.get('test-password'));
            await app.open(`/circuits/circuit-types/${typeId}/delete`);
            await expect(screen.getByText('In use by 1 circuit')).toBeVisible({ timeout: 30_000 });
            await expect(screen.getByRole('link', circuit.cid)).toBeVisible();
            await expect(screen.getByRole('button', 'Delete Circuit Type')).toBeDisabled();
            await agent.assert(`The delete dialog says the circuit type is still in use and lists ${circuit.cid}.`);
            expect(await statusOf(admin.api, 'GET', `/api/v1/circuits/circuit-types/${typeId}`)).toBe(200);
          },
          typeId,
        );
      },
    );
  });
});
