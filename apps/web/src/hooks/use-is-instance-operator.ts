import { tsr } from '~/lib/api';

import { PLUGIN_HOST_CONTEXT_QUERY } from './plugin-host-context-query';

export function useIsInstanceOperator(): { isInstanceOperator: boolean; isPending: boolean } {
  const { data, isPending } = tsr.getPluginHostContext.useQuery(PLUGIN_HOST_CONTEXT_QUERY);

  return {
    isInstanceOperator: data?.status === 200 && data.body.isInstanceOperator,
    isPending,
  };
}
