import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import {
  isSsoSessionRequiredResponse,
  markSsoSessionRequired,
  SSO_SESSION_REQUIRED_QUERY_KEY,
} from '../sso-session-required';

const refusal = {
  status: 403,
  body: { statusCode: 403, message: 'x', error: 'SSO_SESSION_REQUIRED' },
};

describe('isSsoSessionRequiredResponse', () => {
  it('detects a 403 response with the SSO error value', () => {
    expect(isSsoSessionRequiredResponse(refusal)).toBe(true);
  });

  it('ignores a 403 with another error value', () => {
    expect(isSsoSessionRequiredResponse({ status: 403, body: { statusCode: 403, error: 'Forbidden' } })).toBe(false);
    expect(isSsoSessionRequiredResponse({ status: 403, body: 'SSO_SESSION_REQUIRED' })).toBe(false);
  });

  it('ignores a 401 and a value that is not a record', () => {
    expect(isSsoSessionRequiredResponse({ ...refusal, status: 401 })).toBe(false);
    expect(isSsoSessionRequiredResponse(null)).toBe(false);
    expect(isSsoSessionRequiredResponse('SSO_SESSION_REQUIRED')).toBe(false);
    expect(isSsoSessionRequiredResponse(new Error('SSO_SESSION_REQUIRED'))).toBe(false);
  });
});

describe('markSsoSessionRequired', () => {
  it('sets the flag in the query cache only for a detected response', () => {
    const queryClient = new QueryClient();

    markSsoSessionRequired(queryClient, { status: 403, body: { error: 'Forbidden' } });
    expect(queryClient.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBeUndefined();

    markSsoSessionRequired(queryClient, refusal);
    expect(queryClient.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBe(true);
  });

  it('loses the flag when the query cache is cleared', () => {
    const queryClient = new QueryClient();
    markSsoSessionRequired(queryClient, refusal);

    queryClient.clear();

    expect(queryClient.getQueryData(SSO_SESSION_REQUIRED_QUERY_KEY)).toBeUndefined();
  });
});
