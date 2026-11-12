// Proves: a port whose cable runs to another supplier's port is refused a forced delete with a reason, in the API, its preview and its dialog, and nothing is removed.
// Setup: two fresh supplier labs and an operator-style cable between their switches, inserted over SQL since the API refuses cross-supplier cables.
import { test } from '@e2e-dev/web';
import { CABLE_PORT_SLUGS } from '@repo/utils';
import { expect, secrets } from 'e2e';
import { randomUUID } from 'node:crypto';
import { createPort, portPage, portPath, withCablingLab } from '../support/cabling.js';
import { forced } from '../support/force-delete.js';
import { read, sql } from '../support/ipam.js';
import { signInToApp } from '../support/team.js';

const REFUSAL =
  'This port is tied to 1 cable another organization owns, so it cannot be force-deleted. Ask an operator to detach them first.';

test(
  "a forced delete of a port cabled to another supplier's port is refused",
  { timeout: 240_000 },
  async ({ app, screen }) => {
    await withCablingLab(async (mine) => {
      await withCablingLab(async (theirs) => {
        const { api } = mine.owner;
        const port = await createPort(api, 'interface', mine.devices.switchA);
        const farEnd = await createPort(theirs.owner.api, 'interface', theirs.devices.switchA);
        const cableId = randomUUID();
        const ends = async () =>
          sql(async (client) => {
            const { rows } = await client.query(`SELECT 1 FROM "CableTermination" WHERE "cableId" = $1`, [cableId]);
            return rows.length;
          });
        await sql(async (client) => {
          await client.query(`INSERT INTO "Cable" (id, "updatedAt") VALUES ($1, NOW())`, [cableId]);
          await client.query(
            `INSERT INTO "CableTermination" (id, "cableId", "cableSide", "terminationType", "terminationId")
             VALUES ($1, $2, 'A', 'INTERFACE', $3), ($4, $2, 'B', 'INTERFACE', $5)`,
            [randomUUID(), cableId, port.id, randomUUID(), farEnd.id],
          );
        });

        const refused = await api.request('DELETE', forced(portPath(port)), {});
        expect({ status: refused.status, body: refused.body }).toMatchObject({
          status: 409,
          body: { message: REFUSAL },
        });
        expect(await read(api, `/dcim/delete-impact/${CABLE_PORT_SLUGS.INTERFACE}/${port.id}`)).toMatchObject({
          refusal: REFUSAL,
        });
        expect({ port: (await api.request('GET', portPath(port))).status, ends: await ends() }).toEqual({
          port: 200,
          ends: 2,
        });

        await signInToApp(app, screen, mine.owner.user.email, secrets.get('test-password'));
        await app.open(`${portPage(port)}/delete`);
        const dialog = screen.getByRole('alertdialog');
        await expect(dialog).toContainText(REFUSAL, { timeout: 30_000 });
        await expect(dialog.getByRole('button', 'Delete everything')).toHaveCount(0);
      });
    });
  },
);
