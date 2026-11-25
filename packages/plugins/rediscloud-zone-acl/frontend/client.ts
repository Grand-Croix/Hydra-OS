import { initClient } from '@ts-rest/core';
import { initTsrReactQuery } from '@ts-rest/react-query/v5';

import { contractFragment } from '../contract';

export const tsr = initTsrReactQuery(contractFragment, {
  baseUrl: '',
  baseHeaders: {},
  credentials: 'include',
});

// Credential reveal is a one-off imperative fetch, not a cached query, so it goes through the
// plain client rather than a `tsr` query hook.
export const apiClient = initClient(contractFragment, { baseUrl: '', baseHeaders: {}, credentials: 'include' });

export const STATUS_QUERY_KEY = ['rediscloud-zone-acl-status'];
export const ZONES_QUERY_KEY = ['rediscloud-zone-acl-zones'];
