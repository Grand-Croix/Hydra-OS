// Proves: a user in another organization can't change or delete this organization's records by ID.
// Setup: org A's own records take real writes; the seeded supplier's records only get renames to their current names.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import {
  callStatuses,
  crossTenantWrites,
  everyStatus,
  recordPaths,
  recordState,
  supplierPaths,
  supplierRecords,
  withTenants,
} from '../support/tenants.js';

test("another organization's records cannot be changed or deleted by id", async () => {
  await withTenants(async (newTenant) => {
    const a = await newTenant('writes-a');
    const b = await newTenant('writes-b');
    const records = await a.createRecords();
    const before = await recordState(a.api, records);
    const supplier = await supplierRecords();
    const writes = crossTenantWrites(recordPaths(records), supplierPaths(supplier), supplier);

    expect(await callStatuses(b.api, writes)).toEqual(everyStatus(writes, 404));
    expect(await recordState(a.api, records)).toEqual(before);
  });
});
