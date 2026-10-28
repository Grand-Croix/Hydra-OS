import type { Screen } from 'e2e';
import pg from 'pg';
import { z } from 'zod';
import type { AuthApi } from './auth.js';
import { page, parseResponse } from './organizations.js';

const DATABASE_URL = process.env.VERIFY_DATABASE_URL ?? 'postgresql://brokkr@127.0.0.1:5432/brokkr';

const WebhookBody = z.object({
  id: z.string(),
  endpoint: z.string(),
  events: z.array(z.string()),
  isActive: z.boolean(),
  description: z.string().nullable(),
});
const CreatedWebhookBody = WebhookBody.extend({ secret: z.string() });
const DeliveryBody = z.object({
  id: z.string(),
  webhookId: z.string(),
  eventType: z.string(),
  status: z.string(),
  statusCode: z.number().nullable(),
  attemptNumber: z.number(),
  payload: z.unknown(),
});

export type Webhook = z.infer<typeof WebhookBody>;
export type CreatedWebhook = z.infer<typeof CreatedWebhookBody>;
export type Delivery = z.infer<typeof DeliveryBody>;

export const LISTING_EVENT = 'DEVICE_LISTING_UPDATED';
export const OTHER_LISTING_EVENT = 'DEVICE_LISTING_CREATED';

export function webhookUrl(label: string): string {
  return `https://${label}-${Date.now().toString(36)}.example.com/hooks`;
}

export async function createWebhook(
  api: AuthApi,
  options: { endpoint: string; events: string[]; isActive?: boolean },
): Promise<CreatedWebhook> {
  const response = await api.request('POST', '/api/v1/organizations/webhooks', {
    endpoint: options.endpoint,
    events: options.events,
    isActive: options.isActive ?? true,
  });
  return parseResponse(response, 201, CreatedWebhookBody, 'webhook creation');
}

export async function updateWebhook(
  api: AuthApi,
  id: string,
  changes: { endpoint: string; events: string[]; isActive?: boolean },
): Promise<Webhook> {
  const response = await api.request('PATCH', `/api/v1/organizations/webhooks/${id}`, changes);
  return parseResponse(response, 200, WebhookBody, 'webhook update');
}

export async function webhooks(api: AuthApi): Promise<Webhook[]> {
  const response = await api.request('GET', '/api/v1/organizations/webhooks?pageSize=100');
  return parseResponse(response, 200, page(WebhookBody), 'listing webhooks').data;
}

export async function deleteWebhook(api: AuthApi, id: string): Promise<void> {
  const response = await api.request('DELETE', `/api/v1/organizations/webhooks/${id}`, {});
  if (response.status !== 204) throw new Error(`webhook deletion failed with status ${response.status}`);
}

/** The API hides a deleted webhook's deliveries, so only a direct read can show whether it kept receiving them. */
export async function storedDeliveries(
  webhookId: string,
  options: { eventType?: string; after?: Date } = {},
): Promise<{ eventType: string; createdAt: Date }[]> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const result = await client.query<{ eventType: string; createdAt: Date }>(
      `SELECT "eventType", "createdAt" FROM "WebhookDelivery"
       WHERE "webhookId" = $1
         AND ($2::text IS NULL OR "eventType"::text = $2)
         AND ($3::timestamptz IS NULL OR "createdAt" > $3)
       ORDER BY "createdAt"`,
      [webhookId, options.eventType ?? null, options.after ?? null],
    );
    return result.rows;
  } finally {
    await client.end();
  }
}

export function webhookRow(screen: Screen, endpoint: string) {
  return screen.getByRole('row').filter({ hasText: endpoint });
}
