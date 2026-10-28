import { z } from 'zod';

export const SubscriptionSchema = z
  .object({
    id: z.number().describe('RedisCloud subscription id.'),
    name: z.string().describe('RedisCloud subscription name.'),
  })
  .passthrough()
  .describe('A RedisCloud Cloud API subscription.');

export const DatabaseSchema = z
  .object({
    id: z.number().describe('RedisCloud database id within its subscription.'),
    name: z.string().describe('RedisCloud database name.'),
  })
  .passthrough()
  .describe('A RedisCloud database belonging to a subscription.');

export const AclRuleSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL rule (Redis rule) id.'),
    name: z.string().describe('RedisCloud ACL rule name.'),
  })
  .passthrough()
  .describe('A RedisCloud ACL rule defining allowed Redis commands and key patterns.');

export const AclRoleSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL role id.'),
    name: z.string().describe('RedisCloud ACL role name.'),
  })
  .passthrough()
  .describe('A RedisCloud ACL role binding a rule to databases.');

export const AclUserSchema = z
  .object({
    id: z.number().describe('RedisCloud ACL user id.'),
    name: z.string().describe('RedisCloud ACL user name.'),
  })
  .passthrough()
  .describe('A RedisCloud ACL user assigned to a role.');

export const SubscriptionListSchema = z
  .object({
    subscriptions: z.array(SubscriptionSchema).describe('Subscriptions visible to the API credentials.'),
  })
  .passthrough()
  .describe('RedisCloud subscription list response.');

export const DatabaseListSchema = z
  .object({
    subscription: z
      .array(
        z
          .object({
            databases: z.array(DatabaseSchema).describe('Databases within a subscription.'),
          })
          .passthrough(),
      )
      .describe('Per-subscription database groupings returned by the databases endpoint.'),
  })
  .passthrough()
  .describe('RedisCloud database list response.');

export const AclRuleListSchema = z
  .object({
    redisRules: z.array(AclRuleSchema).describe('ACL rules defined on the account.'),
  })
  .passthrough()
  .describe('RedisCloud ACL rule list response.');

export const AclRoleListSchema = z
  .object({
    roles: z.array(AclRoleSchema).describe('ACL roles defined on the account.'),
  })
  .passthrough()
  .describe('RedisCloud ACL role list response.');

export const AclUserListSchema = z
  .object({
    users: z.array(AclUserSchema).describe('ACL users defined on the account.'),
  })
  .passthrough()
  .describe('RedisCloud ACL user list response.');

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
          .object({
            description: z.string().optional().describe('Failure detail for a processing-error task.'),
            status: z.string().optional().describe('HTTP-style status for the failure, e.g. "404 NOT_FOUND".'),
            type: z.string().optional().describe('Structured error type, e.g. "ACL_USER_NOT_FOUND".'),
          })
          .passthrough()
          .optional()
          .describe('Error envelope populated when the task ends in processing-error.'),
      })
      .passthrough()
      .optional()
      .describe('Populated once the task reaches a terminal state.'),
  })
  .passthrough()
  .describe('RedisCloud Cloud API asynchronous task descriptor returned by create/delete operations.');

export type Subscription = z.infer<typeof SubscriptionSchema>;
export type Database = z.infer<typeof DatabaseSchema>;
export type AclRule = z.infer<typeof AclRuleSchema>;
export type AclRole = z.infer<typeof AclRoleSchema>;
export type AclUser = z.infer<typeof AclUserSchema>;
export type TaskEnvelope = z.infer<typeof TaskEnvelopeSchema>;
