import { z } from 'zod';

export enum FrameKind {
  DATA = 'DATA',
  RESIZE = 'RESIZE',
  ACK = 'ACK',
  HELLO = 'HELLO',
  CLOSE = 'CLOSE',
}

export enum ConsoleRole {
  PRODUCER = 'PRODUCER',
  CONSUMER = 'CONSUMER',
}

export enum ConsoleAttachMode {
  WRITE = 'WRITE',
  READ_ONLY = 'READ_ONLY',
}

const uint32 = z.number().int().nonnegative().max(0xffffffff);
const uint64 = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const DataFrameSchema = z.object({
  frameKind: z.literal(FrameKind.DATA).describe('Discriminator marking a terminal-payload data frame.'),
  seq: uint64.describe(
    'Monotonic per-stream byte sequence number for this producer leg, used to correlate ACK watermarks.',
  ),
  payload: z
    .custom<Uint8Array>((value) => value instanceof Uint8Array, { message: 'payload must be a Uint8Array' })
    .describe('Raw terminal bytes (pty output or writer input); never decoded as text on the wire.'),
});
export type DataFrame = z.infer<typeof DataFrameSchema>;

export const ResizeFrameSchema = z.object({
  frameKind: z.literal(FrameKind.RESIZE).describe('Discriminator marking a pty window-resize frame.'),
  cols: uint32.describe('New terminal width in columns.'),
  rows: uint32.describe('New terminal height in rows.'),
});
export type ResizeFrame = z.infer<typeof ResizeFrameSchema>;

export const AckFrameSchema = z.object({
  frameKind: z.literal(FrameKind.ACK).describe('Discriminator marking a flow-control acknowledgement frame.'),
  ackedBytes: uint64.describe(
    'Total bytes the peer has consumed; drives the high/resume watermark back-pressure loop.',
  ),
});
export type AckFrame = z.infer<typeof AckFrameSchema>;

export const HelloFrameSchema = z.object({
  frameKind: z
    .literal(FrameKind.HELLO)
    .describe('Discriminator marking the opening handshake frame a leg dials in with.'),
  sessionId: z.string().min(1).describe('Hub-minted console session id this leg binds to.'),
  plaintextToken: z
    .string()
    .min(1)
    .describe('Single-use hub-minted session token redeemed on connect; never logged, never persisted plaintext.'),
  role: z.nativeEnum(ConsoleRole).describe('Whether the dialing party is the console PRODUCER or a CONSUMER attach.'),
  attachMode: z
    .nativeEnum(ConsoleAttachMode)
    .describe('Whether this leg may write to the console (WRITE) or only observe (READ_ONLY).'),
});
export type HelloFrame = z.infer<typeof HelloFrameSchema>;

export const CloseFrameSchema = z.object({
  frameKind: z.literal(FrameKind.CLOSE).describe('Discriminator marking a graceful stream-close frame.'),
  reason: z.string().describe('Human-readable close reason; safe to log.'),
});
export type CloseFrame = z.infer<typeof CloseFrameSchema>;

export const FrameSchema = z
  .discriminatedUnion('frameKind', [
    DataFrameSchema,
    ResizeFrameSchema,
    AckFrameSchema,
    HelloFrameSchema,
    CloseFrameSchema,
  ])
  .describe('The framed console wire protocol: every message on a console stream is exactly one of these kinds.');
export type Frame = z.infer<typeof FrameSchema>;

export const ProducerOutboundFrameSchema = z
  .discriminatedUnion('frameKind', [HelloFrameSchema, DataFrameSchema, CloseFrameSchema])
  .describe('Frames a producer (PTY host) leg may send toward the relay.');
export type ProducerOutboundFrame = z.infer<typeof ProducerOutboundFrameSchema>;

export const PRODUCER_INBOUND_FRAME_KINDS = [FrameKind.ACK, FrameKind.RESIZE, FrameKind.DATA, FrameKind.CLOSE] as const;

export const ProducerInboundFrameSchema = z
  .discriminatedUnion('frameKind', [AckFrameSchema, ResizeFrameSchema, DataFrameSchema, CloseFrameSchema])
  .describe('Frames a producer (PTY host) leg may receive from the relay.');
export type ProducerInboundFrame = z.infer<typeof ProducerInboundFrameSchema>;

export function closeFrame(reason: string): CloseFrame {
  return { frameKind: FrameKind.CLOSE, reason };
}
