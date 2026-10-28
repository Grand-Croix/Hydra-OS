import { readFileSync } from 'node:fs';

import { createClient, type Client } from '@connectrpc/connect';
import { createGrpcTransport, type GrpcTransportOptions } from '@connectrpc/connect-node';

import { getErrorMessage } from '@repo/utils';
import type { AgentConfig } from '../config';
import { AgentService } from '../gen/brokkr/agent/v1/agent_pb';
import { makeLogger } from '../logger';
import { bearerTokenInterceptor } from './auth-interceptor';
const logger = makeLogger('pool');

export type AgentServiceClient = Client<typeof AgentService>;

export interface TransportPool {
  getClient(bridgeAddress: string): AgentServiceClient;
  removeBridge(bridgeAddress: string): void;
  listAddresses(): string[];
}

function tryReadPem(path: string, role: string): Buffer | undefined {
  try {
    return readFileSync(path);
  } catch (error) {
    logger.warn('gRPC TLS material not readable, proceeding without it', {
      role,
      path,
      err: getErrorMessage(error),
    });
    return undefined;
  }
}

function readTlsMaterial(config: AgentConfig): {
  ca: Buffer | undefined;
  rejectUnauthorized: boolean;
} {
  const caPath = config.tls.ca_bundle_path;
  const rejectUnauthorized = config.tls.reject_unauthorized;
  if (!rejectUnauthorized) {
    logger.warn(
      'TLS certificate verification is DISABLED (tls.reject_unauthorized=false); bearer tokens are exposed to an active MITM — dev/fixture use only',
      { setting: 'tls.reject_unauthorized' },
    );
  }
  return {
    ca: caPath !== undefined ? tryReadPem(caPath, 'ca') : undefined,
    rejectUnauthorized,
  };
}

export type TransportFactory = (
  baseUrl: string,
  tlsMaterial: ReturnType<typeof readTlsMaterial>,
) => GrpcTransportOptions;

function defaultTransportFactory(
  baseUrl: string,
  tlsMaterial: ReturnType<typeof readTlsMaterial>,
): GrpcTransportOptions {
  return {
    baseUrl,
    nodeOptions: {
      ca: tlsMaterial.ca,
      rejectUnauthorized: tlsMaterial.rejectUnauthorized,
    },
  };
}

interface PoolEntry {
  client: AgentServiceClient;
}

export function createTransportPool(
  config: AgentConfig,
  transportFactory: TransportFactory = defaultTransportFactory,
): TransportPool {
  const entries = new Map<string, PoolEntry>();
  const tlsMaterial = readTlsMaterial(config);
  if (config.insecure) {
    logger.warn(
      'Transport pool running in INSECURE plaintext-h2c mode (insecure=true); bearer tokens are transmitted unencrypted — dev/fixture use only',
      { setting: 'insecure' },
    );
  }

  return {
    getClient(bridgeAddress: string): AgentServiceClient {
      let entry = entries.get(bridgeAddress);
      if (!entry) {
        logger.debug('creating gRPC transport', { address: bridgeAddress });
        const transportOpts = transportFactory(bridgeAddress, tlsMaterial);
        const transport = createGrpcTransport({
          ...transportOpts,
          interceptors: [bearerTokenInterceptor(config.auth.token), ...(transportOpts.interceptors ?? [])],
        });
        const client = createClient(AgentService, transport);
        entry = { client };
        entries.set(bridgeAddress, entry);
      }
      return entry.client;
    },

    removeBridge(bridgeAddress: string): void {
      if (entries.delete(bridgeAddress)) {
        logger.debug('removed gRPC transport from pool', { address: bridgeAddress });
      }
    },

    listAddresses(): string[] {
      return [...entries.keys()];
    },
  };
}

// Shares `primary`'s address set but mints its own transports, keeping log/trace RPCs off the
// OpenSession connection (a ReportLogs burst trips HTTP/2 flood protection; the GOAWAY kills the session).
export function createSiblingTransportPool(
  primary: TransportPool,
  config: AgentConfig,
  transportFactory: TransportFactory = defaultTransportFactory,
): TransportPool {
  const own = createTransportPool(config, transportFactory);
  return {
    getClient: (bridgeAddress: string): AgentServiceClient => own.getClient(bridgeAddress),
    removeBridge: (bridgeAddress: string): void => own.removeBridge(bridgeAddress),
    listAddresses: (): string[] => primary.listAddresses(),
  };
}
