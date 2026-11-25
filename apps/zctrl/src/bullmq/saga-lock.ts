import { parsePluginSagaName } from '@hydrahost/plugin-sdk';

import { deviceSagaLock, pluginSagaLock, scanSagaLock } from '../common/redis/redis-keys';
import { coerceEnvelopeId, hasEnvelopeId } from '../saga-framework/dispatch-payload';

import { LOCKLESS_SAGAS } from './bullmq.types';

export function resolveLockKey(sagaName: string, payload: Record<string, unknown>): string | null {
  if (LOCKLESS_SAGAS.has(sagaName)) {
    return null;
  }

  // A plugin saga locks only what its plugin asked for: its device_id must never contend with core device sagas.
  const plugin = parsePluginSagaName(sagaName);
  if (plugin !== null) {
    return typeof payload.lock_key === 'string' && payload.lock_key !== ''
      ? pluginSagaLock(plugin.pluginId, payload.lock_key)
      : null;
  }

  const deviceId = coerceEnvelopeId(payload.device_id);
  if (hasEnvelopeId(deviceId)) {
    return deviceSagaLock(String(deviceId));
  }

  const subnet = coerceEnvelopeId(payload.subnet);
  if (hasEnvelopeId(subnet)) {
    return scanSagaLock(String(subnet));
  }

  return null;
}
