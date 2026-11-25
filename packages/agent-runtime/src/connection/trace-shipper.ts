import { create } from '@bufbuild/protobuf';
import { Code, ConnectError } from '@connectrpc/connect';

import { hashDeviceId, type TransportPool } from '@repo/agent-channel-client';
import { TraceBatchSchema } from '@repo/agent-channel-client/gen/brokkr/agent/v1/agent_pb';
import type { TraceSender } from '../telemetry/relay-exporter';

export function createTraceSender(args: { deviceId: string; pool: TransportPool }): TraceSender {
  return async (otlpTraces: Uint8Array): Promise<void> => {
    const addresses = [...args.pool.listAddresses()].sort();
    if (addresses.length === 0) throw new Error('no zone controller transports available');
    const start = hashDeviceId(args.deviceId) % addresses.length;
    let lastError: unknown;
    for (let i = 0; i < addresses.length; i++) {
      const address = addresses[(start + i) % addresses.length];
      if (address === undefined) continue;
      try {
        await args.pool
          .getClient(address)
          .reportTraces(create(TraceBatchSchema, { deviceId: args.deviceId, otlpTraces }));
        return;
      } catch (error) {
        if (
          error instanceof ConnectError &&
          (error.code === Code.ResourceExhausted || error.code === Code.Unimplemented)
        ) {
          // Zone-controller-side cap or rollout skew: drop rather than duplicate via another one.
          return;
        }
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  };
}
