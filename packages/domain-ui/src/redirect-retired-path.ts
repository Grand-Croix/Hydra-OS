import { redirect, type ParsedLocation } from '@tanstack/react-router';

/** Sends a retired location to its live path as a replace redirect, with the query string and hash intact. No-op without a target. */
export function redirectRetiredPath(to: string | undefined, location: Pick<ParsedLocation, 'searchStr' | 'hash'>) {
  if (to === undefined) return;
  const hash = location.hash ? `#${location.hash}` : '';
  throw redirect({ href: `${to}${location.searchStr}${hash}`, replace: true });
}
