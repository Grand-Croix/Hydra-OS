import { constants } from 'node:http2';

import type { GrpcTransportOptions } from '@connectrpc/connect-node';

export type SessionManager = NonNullable<GrpcTransportOptions['sessionManager']>;

// connect-node stops pumping a call's request half once the server ends the response, so a bidi
// call the server finishes first stays half-open and keeps the HTTP/2 connection (and process) alive.
export function closeServerEndedStreams(manager: SessionManager): SessionManager {
  return {
    get authority() {
      return manager.authority;
    },
    async request(method, path, headers, options) {
      const stream = await manager.request(method, path, headers, options);
      stream.once('end', () => {
        setImmediate(() => {
          if (!stream.closed && !stream.writableFinished) stream.close(constants.NGHTTP2_NO_ERROR);
        });
      });
      return stream;
    },
    notifyResponseByteRead(stream) {
      manager.notifyResponseByteRead(stream);
    },
  };
}
