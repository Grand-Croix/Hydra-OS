import { z } from 'zod';

export const SubscriptionSchema = z
  .object({
    id: z.number().describe('RedisCloud subscription id.'),
    name: z.string().describe('RedisCloud subscription name.'),
  })
  .passthrough()
  .describe('A RedisCloud Cloud API subscription.');

// databases carry `databaseId` on both plan types (Database / FixedDatabase in the Cloud API v1 OpenAPI document)
export const DatabaseSchema = z
  .object({
    databaseId: z.number().describe('RedisCloud database id within its subscription.'),
    name: z.string().describe('RedisCloud database name.'),
  })
  .passthrough()
  .describe('A RedisCloud database belonging to a subscription.');

export const SubscriptionListSchema = z
  .object({
    subscriptions: z
      .array(SubscriptionSchema)
      .default([])
      .describe('Subscriptions visible to the API credentials; absent when the account has none of that plan type.'),
  })
  .passthrough()
  .describe('RedisCloud subscription list response.');

const DatabaseListEntrySchema = z
  .object({
    databases: z.array(DatabaseSchema).describe('Databases within a subscription.'),
  })
  .passthrough()
  .describe('One subscription grouping of the databases endpoint.');

export const DatabaseListSchema = z
  .object({
    subscription: z
      .union([z.array(DatabaseListEntrySchema), DatabaseListEntrySchema])
      .describe('Per-subscription database groupings: a list on Pro plans, a single object on Essentials plans.'),
  })
  .passthrough()
  .describe('RedisCloud database list response.');

export const TaskStatus = {
  Received: 'received',
  ProcessingInProgress: 'processing-in-progress',
  ProcessingCompleted: 'processing-completed',
  ProcessingError: 'processing-error',
} as const;

export const TaskEnvelopeSchema = z
  .object({
    taskId: z.string().describe('Identifier of the asynchronous task the request enqueued.'),
    status: z.string().describe('Current task state, e.g. received, processing-in-progress, processing-completed.'),
    description: z.string().optional().describe('Human-readable status detail returned by the API.'),
    response: z
      .object({
        resourceId: z.number().optional().describe('Numeric id of the created resource on legacy task responses.'),
        resource: z
          .object({ id: z.number().optional().describe('Numeric id of the created resource.') })
          .passthrough()
          .optional()
          .describe('Resource envelope carrying the created resource id on newer task responses.'),
        error: z
          .string()
          .optional()
          .describe('Error code populated when the task ends in processing-error, e.g. "ACL_USER_NOT_FOUND".'),
        additionalInfo: z.string().optional().describe('Human-readable detail accompanying a processing-error task.'),
      })
      .passthrough()
      .optional()
      .describe('Populated once the task reaches a terminal state.'),
  })
  .passthrough()
  .describe('RedisCloud Cloud API asynchronous task descriptor returned by create/delete operations.');

export type Subscription = z.infer<typeof SubscriptionSchema>;
export type Database = z.infer<typeof DatabaseSchema>;
export type TaskEnvelope = z.infer<typeof TaskEnvelopeSchema>;
