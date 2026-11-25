import { toNodeHandler } from 'better-auth/node';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { libraryRoutesOnRequestPath } from './auth-request-path';

type AuthWebHandler = (webRequest: Request) => Promise<Response>;

// gives the library a request only when it will route on the path that express matched
export function toPathBoundNodeHandler(handle: AuthWebHandler) {
  return async (req: ExpressRequest, res: ExpressResponse): Promise<void> => {
    let received = false;
    const handler = toNodeHandler(async (webRequest) => {
      received = true;
      return libraryRoutesOnRequestPath(webRequest.url, req.url)
        ? handle(webRequest)
        : new Response(null, { status: 404 });
    });
    try {
      await handler(req, res);
    } catch (error) {
      // the adapter builds its URL from the Host and X-Forwarded-Proto headers and throws when it cannot
      if (received) throw error;
      res.status(404).end();
    }
  };
}
