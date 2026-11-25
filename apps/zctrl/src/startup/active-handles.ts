import { activeResourceTypes, isRecord, summarizeActiveResources } from '@repo/utils';

import { readHandleLabel } from '../common/redis/redis-handle-label';

export function activeResourceCount(): number {
  return activeResourceTypes().length;
}

// names what is still keeping the libuv loop referenced. Read from the undocumented handle list
// when available, falling back to the public resource-kind census.
export function describeActiveHandles(): string {
  const summary = summarizeActiveResources();
  const handles = process._getActiveHandles?.();
  if (handles === undefined) return `${summary}; handle detail unavailable`;
  const details = handles.map(describeHandle).join(', ');
  return `${summary}; handles[${handles.length}]: ${details === '' ? 'none' : details}`;
}

function describeHandle(handle: unknown): string {
  if (!isRecord(handle)) return `<${typeof handle}>`;
  const parts: string[] = [typeName(handle)];

  const label = readHandleLabel(handle);
  if (label !== null) parts.push(`label=${label}`);

  const fd = numberAt(handle, 'fd') ?? nestedFd(handle);
  if (fd !== null) parts.push(`fd=${fd}`);

  const remoteAddress = stringAt(handle, 'remoteAddress');
  if (remoteAddress !== null) parts.push(`remote=${remoteAddress}:${numberAt(handle, 'remotePort') ?? '?'}`);

  const localPort = numberAt(handle, 'localPort');
  if (localPort !== null) parts.push(`localPort=${localPort}`);

  const idleTimeout = numberAt(handle, '_idleTimeout');
  if (idleTimeout !== null) parts.push(`idleTimeout=${idleTimeout}`);

  const repeat = numberAt(handle, '_repeat');
  if (repeat !== null) parts.push(`repeat=${repeat}`);

  const onTimeout = handle._onTimeout;
  if (typeof onTimeout === 'function') parts.push(`onTimeout=${onTimeout.name === '' ? 'anonymous' : onTimeout.name}`);

  return `{${parts.join(' ')}}`;
}

function typeName(handle: Record<string, unknown>): string {
  const ctor = handle.constructor;
  if (typeof ctor === 'function' && ctor.name !== '') return ctor.name;
  return 'unknown';
}

function nestedFd(handle: Record<string, unknown>): number | null {
  const inner = handle._handle;
  return isRecord(inner) ? numberAt(inner, 'fd') : null;
}

function numberAt(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' ? value : null;
}

function stringAt(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : null;
}
