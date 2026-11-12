import { type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';

import type { RouteCapability } from './lab-capability';

export const LAB_ROUTE = 'lab:route';
export const LAB_PUBLIC_ROUTE = 'lab:public-route';

export interface LabRouteOptions {
  capability?: RouteCapability;
  audit?: boolean;
}

// must sit below @TsRestHandler: a multi-route handler copies metadata at decoration time, so a tag above is dropped
export const LabRoute = (opts: LabRouteOptions) => SetMetadata(LAB_ROUTE, opts);

/** A handler with no `@LabRoute` is priced `read`. */
export function declaredLabRoute(
  reflector: Reflector,
  handler: ReturnType<ExecutionContext['getHandler']>,
): { options: LabRouteOptions | undefined; capability: RouteCapability } {
  const options = reflector.get<LabRouteOptions | undefined>(LAB_ROUTE, handler);
  return { options, capability: options?.capability ?? 'read' };
}

/** The one exemption from LabAuthGuard, for the readiness probe that cannot present a token.
 *  Pinned to a single handler by the route sweep — never add a second. */
export const PublicLabRoute = () => SetMetadata(LAB_PUBLIC_ROUTE, true);
