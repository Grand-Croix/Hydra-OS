import { redirectRetiredPath } from '@repo/domain-ui/redirect-retired-path';
import { notFound, type ParsedLocation } from '@tanstack/react-router';

// Retired tenant paths: /dcim/bridges and every sub-route move to /dcim/zctrls. The query string
// and the hash ride along so a bookmarked filtered list or a tab anchor still lands where it did.
// The router matches routes without regard to case, so the prefix match ignores case; the tail keeps its case.
const RETIRED_ZCTRL_PREFIX = /^\/dcim\/bridges(?=\/|$)/i;
const LIVE_ZCTRL_PREFIX = '/dcim/zctrls';

/** Rewrites a retired `/dcim/bridges` location to its `/dcim/zctrls` twin, query string and hash intact. */
export function redirectRetiredZctrlPath(location: ParsedLocation) {
  if (!RETIRED_ZCTRL_PREFIX.test(location.pathname)) throw notFound();
  redirectRetiredPath(location.pathname.replace(RETIRED_ZCTRL_PREFIX, LIVE_ZCTRL_PREFIX), location);
}
