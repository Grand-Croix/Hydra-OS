import { z } from 'zod/v4';
import { typeIdSchema } from './typeid';

// Long-polled by BOSS and re-sent on every poll until acked: at least once, so BOSS must
// handle repeats.
export const COMMAND_TYPES = ['update_notice'] as const;

const commandBase = {
  id: typeIdSchema('cmd'),
  createdAt: z.iso.datetime({ offset: true }),
  // Not returned once past; BOSS can drop a command it holds past this too.
  expiresAt: z.iso.datetime({ offset: true }),
};

export const CommandSchema = z.discriminatedUnion('type', [
  // A newer BOSS release is out. Informational: BOSS decides whether to act.
  z.object({
    ...commandBase,
    type: z.literal('update_notice'),
    payload: z.object({ version: z.string().min(1), url: z.url() }),
  }),
]);

export type Command = z.infer<typeof CommandSchema>;
export type CommandPayload<T extends Command['type']> = Extract<Command, { type: T }>['payload'];

export const MAX_COMMANDS_PER_POLL = 50;
export const MAX_WAIT_SECONDS = 30;

export const PollCommandsQuerySchema = z.strictObject({
  waitSeconds: z.coerce
    .number()
    .int()
    .min(0)
    .max(MAX_WAIT_SECONDS)
    .default(0)
    .describe('Hold the request open up to this long while no command is pending'),
});

export const PollCommandsResponseSchema = z.object({
  // Oldest first, at most 50.
  commands: z.array(CommandSchema),
});

export type PollCommandsResponse = z.infer<typeof PollCommandsResponseSchema>;

export const AckCommandBodySchema = z.strictObject({
  result: z.record(z.string(), z.unknown()).optional(),
});

export type AckCommandBody = z.infer<typeof AckCommandBodySchema>;

export const AckCommandResponseSchema = z.object({
  id: typeIdSchema('cmd'),
  // The first ack's time; acking again changes nothing.
  ackedAt: z.iso.datetime({ offset: true }),
});
