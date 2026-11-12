// Proves: a VRF another organization's prefix points at is refused both a plain and a forced delete with a reason, and stays.
// Setup: two fresh supplier orgs; the second org's prefix is put in the first org's VRF over SQL, since the API only accepts the caller's own VRFs.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { randomUUID } from 'node:crypto';
import { forced } from '../support/force-delete.js';
import { create, read, rejection, sql, withIpamLab } from '../support/ipam.js';

const REFUSAL =
  'This VRF is tied to 1 prefix another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.';

test("a vrf holding another organization's prefix is refused deletion", { timeout: 180_000 }, async () => {
  await withIpamLab(async (mine) => {
    await withIpamLab(async (theirs) => {
      const vrfId = await create(mine.api, '/ipam/vrfs', { name: mine.name('vrf') });
      await sql(async (client) => {
        await client.query(
          `INSERT INTO "Prefix" (id, prefix, "organizationId", "vrfId", "updatedAt")
           VALUES ($1, '10.96.0.0/24', $2, $3, NOW())`,
          [randomUUID(), theirs.organization.id, vrfId],
        );
      });

      expect({
        plain: await rejection(mine.api, 'DELETE', `/ipam/vrfs/${vrfId}`),
        forced: await rejection(mine.api, 'DELETE', forced(`/ipam/vrfs/${vrfId}`)),
      }).toEqual({ plain: { status: 409, message: REFUSAL }, forced: { status: 409, message: REFUSAL } });
      expect(await read(mine.api, `/ipam/vrfs/${vrfId}/delete-impact`)).toMatchObject({
        refusal: REFUSAL,
        removes: [],
      });
      expect((await rejection(mine.api, 'GET', `/ipam/vrfs/${vrfId}`)).status).toBe(200);
    });
  });
});
