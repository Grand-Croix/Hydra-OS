import type { CorsOptionsDelegate } from '@nestjs/common/interfaces/external/cors-options.interface';
import type { NextFunction, Request, Response } from 'express';

import { isStaffHostRequest, type StaffHost } from './staff-host';

const CROSS_ORIGIN_MESSAGE = 'Cross-origin requests are not accepted on this hostname';

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);

// a browser sets Origin and the Sec-Fetch headers itself, and a script cannot change them
function isForeignRequest({ method, headers }: Pick<Request, 'method' | 'headers'>, staffHost: StaffHost): boolean {
  if (headers.origin !== undefined) return headers.origin !== staffHost.origin;
  const site = headers['sec-fetch-site'];
  if (site !== 'same-site' && site !== 'cross-site') return false;
  // a read navigation with no Origin is a link or the sso callback, and a client with no browser sends neither header
  return headers['sec-fetch-mode'] !== 'navigate' || !READ_METHODS.has(method);
}

export function staffHostOriginGuard(
  staffHost: StaffHost | null,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    if (staffHost === null || !isStaffHostRequest(req.headers.host, staffHost)) return next();
    if (!isForeignRequest(req, staffHost)) return next();
    res.status(403).json({ statusCode: 403, message: CROSS_ORIGIN_MESSAGE });
  };
}

export function hubCorsDelegate(input: {
  staffHost: StaffHost | null;
  customerOrigin: string;
}): CorsOptionsDelegate<Pick<Request, 'headers'>> {
  const { staffHost, customerOrigin } = input;
  return (req, callback) => {
    const onStaffHost = staffHost !== null && isStaffHostRequest(req.headers.host, staffHost);
    callback(null, {
      origin: onStaffHost ? staffHost.origin : customerOrigin,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
      // Without this the SPA cannot read the event-log export's truncation signal cross-origin.
      exposedHeaders: ['Content-Disposition', 'X-Event-Log-Truncated'],
    });
  };
}
