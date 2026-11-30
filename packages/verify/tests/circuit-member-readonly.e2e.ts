// Proves: a Member sees a circuit without Edit, Delete, Swap A/Z or termination edit and delete, and the API refuses those writes.
// Setup: a fresh Admin of "Hydra OS Org" creates a circuit with an A side; a fresh Member of the same org reads it.
import { test } from '@e2e-dev/web';
import { expect, secrets } from 'e2e';
import { addTermination, withCircuit, withOrgMember } from '../support/circuits.js';
import { signInToApp, statusOf } from '../support/team.js';

test('a member cannot edit, delete or swap a circuit', { timeout: 300_000 }, async ({ app, agent, screen }) => {
  await withOrgMember('operator', 'admin', async (admin) => {
    await withCircuit(admin.api, 'member', async (circuit, ids) => {
      const a = await addTermination(admin.api, circuit.id, { termSide: 'A', zoneId: ids.zoneId });
      await withOrgMember('operator', 'member', async (member) => {
        const path = `/api/v1/circuits/circuits/${circuit.id}`;
        expect(await statusOf(member.api, 'GET', path)).toBe(200);
        expect(await statusOf(member.api, 'PATCH', path, { description: 'Member edit' })).toBe(403);
        expect(await statusOf(member.api, 'DELETE', path, {})).toBe(403);
        expect(await statusOf(member.api, 'POST', `${path}/terminations/swap`, {})).toBe(403);
        expect(await statusOf(member.api, 'PATCH', `${path}/terminations/${a.id}`, { xconnectId: 'XC-MEMBER' })).toBe(
          403,
        );
        expect(await statusOf(member.api, 'DELETE', `${path}/terminations/${a.id}`, {})).toBe(403);

        await signInToApp(app, screen, member.user.email, secrets.get('test-password'));
        await app.open(`/circuits/circuits/${circuit.id}`);
        await expect(screen.getByRole('heading', circuit.cid)).toBeVisible({ timeout: 30_000 });
        await expect(screen.getByRole('link', 'Add termination Z')).toBeVisible();
        const main = screen.getByRole('main');
        await expect(main.getByRole('link', 'Edit', { exact: true })).toHaveCount(0);
        await expect(main.getByRole('link', 'Delete', { exact: true })).toHaveCount(0);
        await expect(screen.getByRole('button', 'Swap A/Z')).toHaveCount(0);
        await expect(screen.getByRole('link', 'Edit termination A')).toHaveCount(0);
        await expect(screen.getByRole('link', 'Delete termination A')).toHaveCount(0);
        await agent.assert(
          `The circuit ${circuit.cid} shows its details and Termination A, with no edit, delete or swap action.`,
        );

        await app.open(`/circuits/circuits?panel=${circuit.id}`);
        const panel = screen.getByRole('dialog');
        await expect(panel.getByText(circuit.cid).first()).toBeVisible({ timeout: 30_000 });
        await expect(panel.getByRole('link', 'Edit', { exact: true })).toHaveCount(0);
      });
    });
  });
});
