import { Injectable } from '@nestjs/common';
import type { DeviceFirewallRulesResponse } from '@repo/api-client';
import { Logger } from 'src/common/decorators/logger.decorator';
import { LoggerService } from 'src/logger/logger.service';
import { DeviceContextBuilder } from '../device-context/device-context.builder';
import { serializeRule } from './builders';
import { planFirewallRuleset } from './planner';
import type { FirewallFormat, FirewallRule } from './types';

/** Renders a device's firewall ruleset in-process from its `DeviceContext`, serialized per dialect. */
@Injectable()
export class FirewallService {
  constructor(
    private readonly contextBuilder: DeviceContextBuilder,
    @Logger(FirewallService.name) private readonly logger: LoggerService,
  ) {}

  async renderForDevice(deviceId: string, format: FirewallFormat): Promise<DeviceFirewallRulesResponse> {
    this.logger.debug(`Rendering ${format} ruleset for device ${deviceId}`);
    // subnets follow the device's network graph, not prefix org ownership
    const ctx = await this.contextBuilder.build(deviceId, { orgAgnosticPrefixes: true });
    const ruleset = planFirewallRuleset(ctx);

    return {
      deviceId: ruleset.deviceId,
      isVpc: ruleset.isVpc,
      format,
      blocks: ruleset.blocks.map((block) => ({
        id: block.id,
        title: block.title,
        description: block.description,
        vpcOnly: block.vpcOnly,
        commands: block.rules.map((rule) => ({
          command: serializeRule(rule, format),
          comment: ruleComment(rule),
        })),
      })),
    };
  }
}

/** Rule comment, when the variant carries one (default/enable have none). */
function ruleComment(rule: FirewallRule): string | undefined {
  return 'comment' in rule ? rule.comment : undefined;
}
