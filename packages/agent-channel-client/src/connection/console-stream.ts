import { create } from '@bufbuild/protobuf';

import { ConsoleFrameEnvelopeSchema, type ConsoleFrameEnvelope } from '../gen/brokkr/agent/v1/agent_pb';
import type { AgentServiceClient } from './pool';

export interface ConsoleStreamOptions {
  readonly signal?: AbortSignal;
}

// Push-style source for the outbound half of a bidi call: the PTY host pushes encoded frames as
// they occur and the transport pulls them. close() ends the agent half-close; fail() rejects the pull.
export interface FrameQueue {
  push(frame: Uint8Array): void;
  close(): void;
  fail(error: Error): void;
  readonly frames: AsyncIterable<Uint8Array>;
}

export function createFrameQueue(): FrameQueue {
  const buffered: Uint8Array[] = [];
  let closed = false;
  let failure: Error | null = null;
  let wake: (() => void) | null = null;
  const notify = (): void => {
    const w = wake;
    wake = null;
    w?.();
  };
  const frames: AsyncIterable<Uint8Array> = {
    [Symbol.asyncIterator]() {
      return {
        async next(): Promise<IteratorResult<Uint8Array>> {
          while (true) {
            const head = buffered.shift();
            if (head !== undefined) return { value: head, done: false };
            if (failure !== null) throw failure;
            if (closed) return { value: undefined, done: true };
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        },
        async return(): Promise<IteratorResult<Uint8Array>> {
          closed = true;
          buffered.length = 0;
          return { value: undefined, done: true };
        },
      };
    },
  };
  return {
    push(frame) {
      if (closed || failure !== null) return;
      buffered.push(frame);
      notify();
    },
    close() {
      closed = true;
      notify();
    },
    fail(error) {
      if (failure === null) failure = error;
      notify();
    },
    frames,
  };
}

async function* wrapOutbound(frames: AsyncIterable<Uint8Array>): AsyncIterable<ConsoleFrameEnvelope> {
  for await (const frame of frames) {
    yield create(ConsoleFrameEnvelopeSchema, { frame });
  }
}

async function* unwrapInbound(envelopes: AsyncIterable<ConsoleFrameEnvelope>): AsyncIterable<Uint8Array> {
  for await (const envelope of envelopes) {
    yield envelope.frame;
  }
}

// Opens AgentService.ConsoleStream on an existing pool client, so the call inherits that client's
// TLS material and bearer interceptor. Bytes in, bytes out: framing belongs to the console codec.
export function openConsoleStream(
  client: Pick<AgentServiceClient, 'consoleStream'>,
  outbound: AsyncIterable<Uint8Array>,
  options: ConsoleStreamOptions = {},
): AsyncIterable<Uint8Array> {
  const callOptions = options.signal === undefined ? {} : { signal: options.signal };
  return unwrapInbound(client.consoleStream(wrapOutbound(outbound), callOptions));
}
