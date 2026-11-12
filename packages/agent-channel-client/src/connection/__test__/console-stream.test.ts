import { create } from '@bufbuild/protobuf';
import { describe, expect, it, vi } from 'vitest';

import { ConsoleFrameEnvelopeSchema, type ConsoleFrameEnvelope } from '../../gen/brokkr/agent/v1/agent_pb';
import { createFrameQueue, openConsoleStream } from '../console-stream';
import type { AgentServiceClient } from '../pool';

type ConsoleStreamFn = AgentServiceClient['consoleStream'];
type ConsoleStreamInput = Parameters<ConsoleStreamFn>[0];
type ConsoleStreamCallOptions = Parameters<ConsoleStreamFn>[1];

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}

async function* bytes(...chunks: number[][]): AsyncIterable<Uint8Array> {
  for (const c of chunks) yield Uint8Array.from(c);
}

describe('openConsoleStream', () => {
  it('wraps outbound bytes in ConsoleFrameEnvelope and unwraps inbound envelopes back to bytes', async () => {
    const seenOutbound: Uint8Array[] = [];
    const consoleStream = vi.fn<ConsoleStreamFn>(async function* (
      input: ConsoleStreamInput,
    ): AsyncIterable<ConsoleFrameEnvelope> {
      for await (const envelope of input) {
        const frame = envelope.frame ?? new Uint8Array();
        seenOutbound.push(frame);
        yield create(ConsoleFrameEnvelopeSchema, { frame: Uint8Array.from([...frame, 0xee]) });
      }
    });

    const inbound = await collect(openConsoleStream({ consoleStream }, bytes([1, 2], [3])));

    expect(seenOutbound).toEqual([Uint8Array.from([1, 2]), Uint8Array.from([3])]);
    expect(inbound).toEqual([Uint8Array.from([1, 2, 0xee]), Uint8Array.from([3, 0xee])]);
    expect(consoleStream).toHaveBeenCalledTimes(1);
  });

  it('forwards the abort signal as the call option and sends none when absent', async () => {
    const seenOptions: ConsoleStreamCallOptions[] = [];
    // eslint-disable-next-line require-yield
    const consoleStream = vi.fn<ConsoleStreamFn>(async function* (
      _input: ConsoleStreamInput,
      options?: ConsoleStreamCallOptions,
    ): AsyncIterable<ConsoleFrameEnvelope> {
      seenOptions.push(options);
    });
    const controller = new AbortController();

    await collect(openConsoleStream({ consoleStream }, bytes(), { signal: controller.signal }));
    await collect(openConsoleStream({ consoleStream }, bytes()));

    expect(seenOptions).toEqual([{ signal: controller.signal }, {}]);
  });

  it('propagates a transport error raised while reading the inbound half', async () => {
    // eslint-disable-next-line require-yield
    const consoleStream = vi.fn<ConsoleStreamFn>(async function* (): AsyncIterable<ConsoleFrameEnvelope> {
      throw new Error('unauthenticated');
    });
    await expect(collect(openConsoleStream({ consoleStream }, bytes()))).rejects.toThrow('unauthenticated');
  });
});

describe('createFrameQueue', () => {
  it('delivers pushed frames in order and ends after close()', async () => {
    const queue = createFrameQueue();
    queue.push(Uint8Array.from([1]));
    const pending = collect(queue.frames);
    queue.push(Uint8Array.from([2]));
    queue.close();
    expect(await pending).toEqual([Uint8Array.from([1]), Uint8Array.from([2])]);
  });

  it('wakes a waiting consumer when a frame arrives later', async () => {
    const queue = createFrameQueue();
    const iterator = queue.frames[Symbol.asyncIterator]();
    const next = iterator.next();
    queue.push(Uint8Array.from([9]));
    expect(await next).toEqual({ value: Uint8Array.from([9]), done: false });
  });

  it('drains buffered frames before reporting a failure, then rejects', async () => {
    const queue = createFrameQueue();
    queue.push(Uint8Array.from([1]));
    queue.fail(new Error('pty exited'));
    const iterator = queue.frames[Symbol.asyncIterator]();
    expect(await iterator.next()).toEqual({ value: Uint8Array.from([1]), done: false });
    await expect(iterator.next()).rejects.toThrow('pty exited');
  });

  it('ignores pushes after close and drops the buffer when the consumer returns early', async () => {
    const queue = createFrameQueue();
    queue.close();
    queue.push(Uint8Array.from([1]));
    expect(await collect(queue.frames)).toEqual([]);

    const second = createFrameQueue();
    second.push(Uint8Array.from([1]));
    const iterator = second.frames[Symbol.asyncIterator]();
    await iterator.return?.();
    expect(await iterator.next()).toEqual({ value: undefined, done: true });
  });
});
