import type { PluginAudit } from '@hydrahost/plugin-sdk';

import type { ContextService } from '../common/context/context.service';
import { buildContextEventWrite } from '../event-log/context-event-write';
import type { EventLogService } from '../event-log/event-log.service';

const AUDIT_ACTION = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*$/;

export function createPluginAudit(
  eventLog: Pick<EventLogService, 'record'>,
  context: Pick<ContextService, 'organizationId' | 'actorFields' | 'requestFields' | 'requestId' | 'isStaff'>,
  pluginId: string,
): PluginAudit {
  return {
    async record(entry) {
      if (!AUDIT_ACTION.test(entry.action)) {
        throw new Error(`Plugin ${pluginId} audit action "${entry.action}" is not dot-separated lower-case words`);
      }
      await eventLog.record({
        ...buildContextEventWrite(context, {
          resource: `plugin.${pluginId}`,
          action: entry.action,
          actionKey: `plugin.${pluginId}.${entry.action}`,
          targetId: entry.target?.id ?? null,
          targetLabel: entry.target?.type ?? null,
          // host keys last, so a plugin cannot write another plugin's id or its own staff fact
          metadata: { ...entry.metadata, pluginId, isStaff: context.isStaff },
        }),
        organizationId: entry.organizationId ?? context.organizationId,
        durability: 'POST_COMMIT',
        outcome: 'SUCCEEDED',
      });
    },
  };
}
