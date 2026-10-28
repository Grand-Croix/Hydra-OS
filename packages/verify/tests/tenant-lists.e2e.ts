// Proves: list endpoints return only the calling organization's records.
// Setup: two fresh organizations with an API key, webhook and SSH key each; the seeded supplier's records exist too.
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { type OwnRecords, withTenants } from '../support/tenants.js';

function ownLists(records: OwnRecords): Record<string, string[]> {
  return {
    apiKeys: [records.apiKey.id],
    webhooks: [records.webhook.id],
    sshKeys: [records.sshKeyId],
    projects: [records.project.id],
    deployments: [],
    servers: [],
    zones: [],
  };
}

test("list endpoints return only the caller's own organization's records", async () => {
  await withTenants(async (newTenant) => {
    const a = await newTenant('lists-a');
    const b = await newTenant('lists-b');
    const aRecords = await a.createRecords();
    const bRecords = await b.createRecords();

    expect(await a.listedIds()).toEqual(ownLists(aRecords));
    expect(await b.listedIds()).toEqual(ownLists(bRecords));
  });
});
