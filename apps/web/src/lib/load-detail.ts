import { isOk } from '@repo/domain-ui/hooks/use-diagnostics-api';
import type { QueryClient } from '@tanstack/react-query';

type ContractResponse = { status: number; body: unknown };

/** Detail-route loader: primes the cache entry the detail hook reads. A 404 resolves to null, since a
 * loader throw swaps the whole tree for the error page and the not-found copy and the delete dialog
 * never render; any other failure still throws. */
export async function loadDetailItem<R extends ContractResponse>(
  queryClient: QueryClient,
  label: string,
  options: { queryKey: readonly unknown[]; queryFn: () => Promise<R> },
): Promise<Extract<R, { status: 200 }>['body'] | null> {
  const response = await queryClient.fetchQuery(options);
  if (isOk(response)) return response.body;
  if (response.status === 404) return null;
  throw new Error(`Failed to load ${label}`);
}
