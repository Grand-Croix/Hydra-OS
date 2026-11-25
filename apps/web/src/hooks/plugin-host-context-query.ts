import { type contract } from '@repo/api-client';
import { type ClientInferResponseBody } from '@ts-rest/core';

/** The host context of the viewer. A reader outside React passes the same object to the query client, so it shares
 * the cache entry of the hook. */
export const PLUGIN_HOST_CONTEXT_QUERY = { queryKey: ['plugin-host-context'], queryData: {} };

export type PluginHostContextBody = ClientInferResponseBody<typeof contract.getPluginHostContext, 200>;

export interface ViewerAudienceFacts {
  isOperatorAudience: boolean;
  isStaff: boolean;
}

export const NO_AUDIENCE_FACTS: ViewerAudienceFacts = { isOperatorAudience: false, isStaff: false };

/** A hub older than the two audience fields sends `isInstanceOperator` only: it has no staff. */
export function viewerAudienceFacts(body: PluginHostContextBody | undefined): ViewerAudienceFacts {
  if (!body) return NO_AUDIENCE_FACTS;
  const isStaff = body.isStaff === true;
  const isOperatorAudience =
    body.isOperatorAudience === undefined
      ? body.isInstanceOperator === true || isStaff
      : body.isOperatorAudience === true;
  return { isStaff, isOperatorAudience };
}
