// Proves: a server deployed from one organization is withdrawn from the inventory and refused to everyone else.
// Setup: two fresh organizations, each with an SSH key; the seeded GPU server on demand, deployed by the first.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  accepted,
  acrossFreeServers,
  addSshKey,
  createDeployTenant,
  deployedNamed,
  listingStatus,
  offeredListings,
  provision,
  refusal,
  releaseDeploymentOf,
  requestFor,
} from '../support/deploy.js';

test(
  'a server just deployed is withdrawn from the inventory and refused to another organization',
  { timeout: 300_000 },
  async () => {
    const first = await createDeployTenant('deploy-take-first');
    const second = await createDeployTenant('deploy-take-second');
    const firstKey = `verify-take-first-${Date.now().toString(36)}`;
    const secondKey = `verify-take-second-${Date.now().toString(36)}`;
    await addSshKey(first.api, firstKey);
    await addSshKey(second.api, secondKey);

    await acrossFreeServers(first.api, async (device, detail) => {
      const request = await requestFor(first, detail, firstKey);
      accepted(await provision(first.api, device.id, request));
      const created = await deployedNamed(first.api, request.deploymentName);

      expect((await offeredListings(first.api)).map((candidate) => candidate.id)).not.toContain(device.id);
      expect((await offeredListings(second.api)).map((candidate) => candidate.id)).not.toContain(device.id);
      expect(await listingStatus(second.api, device.id)).toBe(404);

      const taken = refusal(await provision(second.api, device.id, await requestFor(second, detail, secondKey)));
      expect(taken.status).toBe(404);
      expect(taken.message).toMatch(/not found/i);
      expect(created.status.value).toBe('awaiting_approval');

      await releaseDeploymentOf(created.id);
      expect(await listingStatus(second.api, device.id)).toBe(200);
      expect((await offeredListings(second.api)).map((candidate) => candidate.id)).toContain(device.id);
    });
  },
);
