import type { ContextService } from 'src/common/context/context.service';
import type { EventLogMetadata, EventLogWrite } from './event-log.types';

export interface ContextEvent {
  resource: string;
  action: string;
  actionKey: string;
  targetId: string | null;
  targetLabel: string | null;
  metadata?: EventLogMetadata;
}

export type ContextEventWrite = Omit<EventLogWrite, 'durability' | 'outcome'>;

export function buildContextEventWrite(
  context: Pick<ContextService, 'organizationId' | 'requestId' | 'actorFields' | 'requestFields'>,
  event: ContextEvent,
): ContextEventWrite {
  return {
    organizationId: context.organizationId,
    tier: 'EVIDENCE',
    resource: event.resource,
    action: event.action,
    actionKey: event.actionKey,
    ...context.actorFields(),
    ...context.requestFields(),
    targetId: event.targetId,
    targetLabel: event.targetLabel,
    requestId: context.requestId ?? null,
    ...(event.metadata ? { metadata: event.metadata } : {}),
  };
}
