import { initTsrReactQuery } from '@ts-rest/react-query/v5';

import { contractFragment } from '../contract';

export const tsr = initTsrReactQuery(contractFragment, {
  baseUrl: '',
  baseHeaders: {},
  credentials: 'include',
});

export const PRIVACY_POLICY_URL = 'https://hydrahost.com/legal/self-hosted-privacy-policy/';
export const HYDRA_CONNECT_README_URL =
  'https://github.com/Hydra-Host/Hydra-OS/blob/master/packages/plugins/hydra-connect/README.md';

// Keyed by organization: the operator check follows the active organization and the host cache outlives a switch.
export const hydraConnectQueryKeys = {
  all: ['hydra-connect'] as const,
  status: (organizationId: string) => ['hydra-connect', organizationId, 'status'] as const,
};
