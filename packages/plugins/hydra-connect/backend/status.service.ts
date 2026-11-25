import {
  PLUGIN_AUDIT,
  PLUGIN_REQUEST_CONTEXT,
  type PluginAudit,
  type PluginRequestContext,
} from '@hydrahost/plugin-sdk';
import { Inject, Injectable } from '@nestjs/common';

import type { HydraConnectConfig, HydraConnectStatus } from '../schemas';
import { HYDRA_CONNECT_CONFIG } from './config.token';
import { InstanceRepository, type InstanceStore } from './instance.repository';
import { UsageNoticeRepository, type UsageNoticeStore } from './usage-notice.repository';

export const READ_PERMISSION = { resource: 'hydra-connect', action: 'read' } as const;

@Injectable()
export class StatusService {
  constructor(
    @Inject(PLUGIN_REQUEST_CONTEXT) private readonly ctx: PluginRequestContext,
    @Inject(HYDRA_CONNECT_CONFIG) private readonly config: HydraConnectConfig,
    @Inject(InstanceRepository) private readonly instances: InstanceStore,
    @Inject(UsageNoticeRepository) private readonly usageNotice: UsageNoticeStore,
    @Inject(PLUGIN_AUDIT) private readonly audit: PluginAudit,
  ) {}

  async status(): Promise<HydraConnectStatus> {
    this.requireReader();
    const [row, usageNoticeDismissedAt] = await Promise.all([this.instances.find(), this.usageNotice.dismissedAt()]);
    const notice =
      row?.updateNoticeVersion && row.updateNoticeUrl && row.updateNoticeAt
        ? { version: row.updateNoticeVersion, url: row.updateNoticeUrl, at: row.updateNoticeAt }
        : null;
    return {
      enabled: this.config.enabled,
      url: this.config.url,
      registered: row !== null,
      instanceId: row?.instanceId ?? null,
      registeredAt: row?.registeredAt ?? null,
      lastHeartbeatAt: row?.lastHeartbeatAt ?? null,
      lastEventSentAt: row?.lastEventSentAt ?? null,
      updateNotice: notice,
      usageNoticeDismissedAt,
    };
  }

  /** Audits before the write, so no dismissal exists without an event-log row naming who made it. */
  async dismissUsageNotice(): Promise<HydraConnectStatus> {
    this.requireReader();
    this.ctx.requireSessionAuth();
    if (!(await this.usageNotice.dismissedAt())) {
      await this.audit.record({ action: 'usage-notice.dismiss' });
      await this.usageNotice.dismiss();
    }
    return this.status();
  }

  private requireReader(): void {
    this.ctx.requireInstanceOperator();
    this.ctx.requirePermission(READ_PERMISSION.resource, READ_PERMISSION.action);
  }
}
