// Proves: a user in another organization gets 404 for this organization's records requested by ID.
// Setup: org A gets an API key, webhook and SSH key; the seeded supplier's deployment, server and zone are only read.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { everyStatus, recordPaths, statuses, supplierPaths, supplierRecords, withTenants } from '../support/tenants.js';

test("another organization's records are not found by id", async () => {
  await withTenants(async (newTenant) => {
    const a = await newTenant('reads-a');
    const b = await newTenant('reads-b');
    const own = recordPaths(await a.createRecords());
    const supplier = supplierPaths(await supplierRecords());

    expect(await statuses(a.api, 'GET', own)).toEqual(everyStatus(own, 200));
    expect(await statuses(b.api, 'GET', own)).toEqual(everyStatus(own, 404));
    expect(await statuses(b.api, 'GET', supplier)).toEqual(everyStatus(supplier, 404));
  });
});
