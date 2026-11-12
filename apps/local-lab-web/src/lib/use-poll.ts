import { createContext, useContext } from 'react';

import type { BannerVariant, ConnectionState, RestartBanner } from '@/lib/use-restart-state';

// keyed on the variant union so a new banner state must declare whether the API answers under it: a pending
// marker means the API is about to go away, and a stale or failed marker read back over HTTP means it answers.
const API_DOWN: Record<BannerVariant, boolean> = {
  pending: true,
  stale: false,
  failed: false,
  unreachable: true,
};

export const apiIsDown = (banner: RestartBanner | null, link: ConnectionState): boolean =>
  link === 'offline' || (banner !== null && API_DOWN[banner.variant]);

const ApiDownContext = createContext(false);
export const ApiDownProvider = ApiDownContext.Provider;

export const useApiDown = (): boolean => useContext(ApiDownContext);

/** No interval while the API is knowingly down — an outage the app itself started must not be polled through. */
export const pollInterval = (ms: number | false, apiDown: boolean): number | false => (apiDown ? false : ms);

/** Gate for every live view's poll. The restart-state poll is deliberately NOT gated: it is how the app learns the API is back. */
export const usePoll = (ms: number | false): number | false => pollInterval(ms, useApiDown());
