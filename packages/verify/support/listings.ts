import { z } from 'zod';
import { ownerApi, page, parseResponse } from './organizations.js';

const ServerBody = z.object({ id: z.string(), name: z.string() });

export interface SupplierListing {
  id: string;
}

export async function supplierListing(): Promise<SupplierListing> {
  const owner = await ownerApi();
  const response = await owner.request('GET', '/api/v1/servers?pageSize=100');
  const servers = parseResponse(response, 200, page(ServerBody), 'listing the supplier inventory').data;
  const server = servers.find((candidate) => !candidate.id.startsWith('00000000-'));
  if (!server) throw new Error(`the supplier inventory has no editable listing; found ${servers.length} servers`);
  return { id: server.id };
}

export async function touchListing(listing: SupplierListing): Promise<void> {
  const owner = await ownerApi();
  const response = await owner.request('PATCH', `/api/v1/servers/${listing.id}/listing`, {
    hourlyPrice: 1.23,
    billingFrequency: 'Weekly',
    isListed: true,
  });
  if (response.status !== 200) throw new Error(`listing update failed with status ${response.status}`);
}
