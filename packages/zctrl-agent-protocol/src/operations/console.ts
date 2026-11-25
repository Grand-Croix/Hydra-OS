import { z } from 'zod';

// console.* — interactive shell sessions on a zone controller host. console.open spawns the PTY
// and returns
// at once; the bytes then ride AgentService.ConsoleStream, keyed by the session id and token below.

export const ConsoleProfile = z
  .enum(['hydra-admin'])
  .describe('OS identity the shell runs as. Only the unprivileged admin account is offered; it escalates with sudo.');
export type ConsoleProfile = z.infer<typeof ConsoleProfile>;

const CONSOLE_CLOSE_REASON_PATTERN = /^[a-z0-9_-]{1,64}$/;

export const open = {
  input: z.object({
    session_id: z
      .string()
      .uuid()
      .describe('Hub-minted session id, echoed in the HELLO frame so the hub can rendezvous the stream.'),
    producer_token: z
      .string()
      .min(1)
      .describe(
        'Single-use token presented in the HELLO frame to prove the stream belongs to this session. Never logged.',
      ),
    profile: ConsoleProfile,
    operator_email: z.string().email().describe('Operator who opened the session; written to the host journal only.'),
    cols: z.number().int().positive().max(0xffff).describe('Initial PTY width in columns.'),
    rows: z.number().int().positive().max(0xffff).describe('Initial PTY height in rows.'),
    idle_timeout_seconds: z
      .number()
      .int()
      .positive()
      .describe('Seconds without I/O in either direction before the agent closes the session.'),
    max_lifetime_seconds: z
      .number()
      .int()
      .positive()
      .describe('Hard ceiling in seconds on total session duration regardless of activity.'),
  }),
  output: z.object({
    child_pid: z.number().int().positive().describe('OS process id of the spawned console child.'),
    started: z.literal(true).describe('Always true; the handler throws rather than returning started=false.'),
    started_at: z.string().datetime().describe('ISO-8601 UTC timestamp at which the child process started.'),
  }),
} as const;

export const close = {
  input: z.object({
    session_id: z.string().uuid().describe('Session to terminate; matches the console.open session_id.'),
    reason: z
      .string()
      .regex(CONSOLE_CLOSE_REASON_PATTERN)
      .describe('Short machine-readable reason for the host journal, e.g. "operator_close".'),
  }),
  output: z.object({
    stopped: z
      .boolean()
      .describe('True when a live session was found and signalled; false when it was already gone (idempotent).'),
  }),
} as const;

export const operations = { open, close } as const;
