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
    publicEndpoint: z.string().optional().describe('Public hostname:port the database accepts connections on.'),
    security: z
      .object({ enableTls: z.boolean().optional().describe('Whether the database requires TLS.') })
      .passthrough()
      .optional()
      .describe('Database security settings.'),
  })
  .passthrough()
  .describe('A RedisCloud database belonging to a subscription.');

export const DatabaseStatusSchema = z
  .object({
    status: z.string().describe('RedisCloud database lifecycle status, e.g. active, active-change-pending.'),
  })
  .passthrough()
  .describe('RedisCloud Cloud API database status response.');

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

export const AclUserSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL user id.'),
    name: z.string().describe('RedisCloud ACL user name, e.g. brokkr-spoke-<zoneId> for a zone spoke user.'),
  })
  .passthrough()
  .describe('A RedisCloud Cloud API ACL user.');

export const AclRoleSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL role id.'),
    name: z.string().describe('RedisCloud ACL role name.'),
    redisRules: z
      .array(
        z
          .object({
            databases: z
              .array(
                z
                  .object({
                    subscriptionId: z.number().describe('Subscription id this database binding targets.'),
                    databaseId: z.number().describe('Database id within the subscription this binding targets.'),
                  })
                  .passthrough(),
              )
              .default([])
              .describe('Databases this rule binding grants the role access to.'),
          })
          .passthrough(),
      )
      .default([])
      .describe('Rule-to-database bindings attached to the role.'),
  })
  .passthrough()
  .describe('A RedisCloud Cloud API ACL role.');

export const AclRuleSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL rule id.'),
    name: z.string().describe('RedisCloud ACL rule name.'),
    acl: z.string().describe('The rule\'s ACL command string, e.g. "+@all -@admin ~zone-id:*".'),
  })
  .passthrough()
  .describe('A RedisCloud Cloud API ACL rule.');

export const AclUserListSchema = z
  .object({
    users: z.array(AclUserSchema).describe('ACL users visible to the API credentials.'),
  })
  .passthrough()
  .describe('RedisCloud ACL user list response.');

export const AclRoleListSchema = z
  .object({
    roles: z.array(AclRoleSchema).describe('ACL roles visible to the API credentials.'),
  })
  .passthrough()
  .describe('RedisCloud ACL role list response.');

export const AclRuleListSchema = z
  .object({
    redisRules: z.array(AclRuleSchema).describe('ACL rules visible to the API credentials.'),
  })
  .passthrough()
  .describe('RedisCloud ACL rule list response.');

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
export type AclUser = z.infer<typeof AclUserSchema>;
export type AclRole = z.infer<typeof AclRoleSchema>;
export type AclRule = z.infer<typeof AclRuleSchema>;
export type TaskEnvelope = z.infer<typeof TaskEnvelopeSchema>;
