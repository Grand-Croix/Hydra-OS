import type { QueryClient } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';

import type { tsr } from '~/lib/api';

type InventoryListingResponse = Awaited<ReturnType<typeof tsr.getInventoryById.query>>;

export function inventoryDeviceQueryKey(deviceId: string) {
  return ['inventory-device', deviceId];
}

export function redirectOnMissingListing(queryClient: QueryClient, deviceId: string): never {
  // ensureQueryData caches the 404 as data; left in place it would keep
  // redirecting after the listing comes back.
  queryClient.removeQueries({ queryKey: inventoryDeviceQueryKey(deviceId), exact: true });
  throw redirect({ to: '/inventory/categories' });
}

export async function loadCheckoutListing(
  queryClient: QueryClient,
  deviceId: string,
  fetchListing: () => Promise<InventoryListingResponse>,
) {
  const listingRes = await queryClient.ensureQueryData({
    queryKey: inventoryDeviceQueryKey(deviceId),
    queryFn: fetchListing,
  });

  if (listingRes.status === 404) {
    redirectOnMissingListing(queryClient, deviceId);
  }

  if (listingRes.status !== 200) {
    throw new Error('Failed to load inventory device for checkout');
  }

  return listingRes.body;
}
