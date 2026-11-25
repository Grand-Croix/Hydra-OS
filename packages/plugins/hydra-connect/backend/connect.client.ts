import { Inject, Injectable } from '@nestjs/common';
import { API_VERSIONS } from '@repo/hydra-connect-client';

import type { HydraConnectConfig } from '../schemas';
import { HYDRA_CONNECT_CONFIG } from './config.token';
import { REQUEST_TIMEOUT_MS } from './connector.constants';

export interface ConnectRequest {
  method: 'GET' | 'POST';
  body?: string;
  apiKey?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ConnectReply {
  status: number;
  body: unknown;
}

/** Raw HTTP to Hydra Connect. Callers zod-parse `body` with the @repo/hydra-connect-client schemas. */
@Injectable()
export class ConnectClient {
  constructor(@Inject(HYDRA_CONNECT_CONFIG) private readonly config: HydraConnectConfig) {}

  async post(path: string, body: unknown, apiKey?: string): Promise<ConnectReply> {
    return this.request(path, { method: 'POST', body: JSON.stringify(body), apiKey });
  }

  async request(
    path: string,
    { method, body, apiKey, timeoutMs = REQUEST_TIMEOUT_MS, signal }: ConnectRequest,
  ): Promise<ConnectReply> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(`${this.config.url}/api${API_VERSIONS.v1}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(apiKey ? { 'x-api-key': apiKey } : {}) },
      body,
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    const json: unknown = await response.json().catch(() => null);
    return { status: response.status, body: json };
  }
}
