import { once } from 'node:events';
import { createServer, type Http2Server, type ServerHttp2Stream } from 'node:http2';
import type { AddressInfo } from 'node:net';

import { create, toBinary } from '@bufbuild/protobuf';
import { createClient } from '@connectrpc/connect';
import { createGrpcTransport, Http2SessionManager } from '@connectrpc/connect-node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentService, ConsoleFrameEnvelopeSchema } from '../../gen/brokkr/agent/v1/agent_pb';
import { createFrameQueue, openConsoleStream } from '../console-stream';
import { closeServerEndedStreams } from '../server-ended-streams';

function grpcMessage(frame: number[]): Buffer {
  const body = toBinary(
    ConsoleFrameEnvelopeSchema,
    create(ConsoleFrameEnvelopeSchema, { frame: Uint8Array.from(frame) }),
  );
  const prefix = Buffer.alloc(5);
  prefix.writeUInt32BE(body.length, 1);
  return Buffer.concat([prefix, body]);
}

// Answers like a hub closing a console session: one frame, OK trailers, END_STREAM, while the
// client's request half is still open. The server keeps reading so only the client can close.
function endFirst(stream: ServerHttp2Stream): void {
  stream.respond({ ':status': 200, 'content-type': 'application/grpc+proto' }, { waitForTrailers: true });
  stream.on('wantTrailers', () => stream.sendTrailers({ 'grpc-status': '0' }));
  stream.end(grpcMessage([7]));
  stream.resume();
}

describe('closeServerEndedStreams', () => {
  let server: Http2Server;
  let baseUrl: string;
  let manager: Http2SessionManager;

  beforeEach(async () => {
    server = createServer();
    server.on('stream', endFirst);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    manager = new Http2SessionManager(baseUrl);
  });

  afterEach(async () => {
    manager.abort();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('closes a bidi stream the server ended while the client still had frames to send', async () => {
    const client = createClient(
      AgentService,
      createGrpcTransport({ baseUrl, sessionManager: closeServerEndedStreams(manager) }),
    );
    const queue = createFrameQueue();

    const inbound: Uint8Array[] = [];
    for await (const frame of openConsoleStream(client, queue.frames)) inbound.push(frame);
    queue.push(Uint8Array.from([1]));
    queue.close();

    expect(inbound).toEqual([Uint8Array.from([7])]);
    await expect.poll(() => manager.state(), { timeout: 2_000 }).toBe('idle');
  });

  it('leaves a call whose request half already finished to close on its own', async () => {
    const client = createClient(
      AgentService,
      createGrpcTransport({ baseUrl, sessionManager: closeServerEndedStreams(manager) }),
    );
    const queue = createFrameQueue();
    queue.close();

    const inbound: Uint8Array[] = [];
    for await (const frame of openConsoleStream(client, queue.frames)) inbound.push(frame);

    expect(inbound).toEqual([Uint8Array.from([7])]);
    await expect.poll(() => manager.state(), { timeout: 2_000 }).toBe('idle');
  });
});
