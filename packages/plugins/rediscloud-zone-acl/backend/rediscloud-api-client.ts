import { getPluginConfigToken } from '@hydrahost/plugin-sdk';
import { BadGatewayException, Inject, Injectable, Logger } from '@nestjs/common';

import type { RedisCloudZoneAclConfig } from '../schemas';
import type { TaskEnvelope } from './rediscloud-api.schemas';
import { DatabaseListSchema, SubscriptionListSchema, TaskEnvelopeSchema, TaskStatus } from './rediscloud-api.schemas';

const REDISCLOUD_ZONE_ACL_CONFIG_TOKEN = getPluginConfigToken('rediscloud-zone-acl');

const REQUEST_TIMEOUT_MS = 15_000;
const TASK_POLL_INTERVAL_MS = 2_000;
const TASK_POLL_MAX_ATTEMPTS = 60;

function isNotFoundTaskError(task: TaskEnvelope): boolean {
  const error = task.response?.error;
  if (!error) return false;
  if (typeof error.status === 'string' && error.status.startsWith('404')) return true;
  if (typeof error.type === 'string' && error.type.endsWith('_NOT_FOUND')) return true;
  const description = typeof error.description === 'string' ? error.description : '';
  return /not found|does not exist|no such/i.test(description);
}

@Injectable()
export class RedisCloudApiClient {
  private readonly logger = new Logger(RedisCloudApiClient.name);

  constructor(@Inject(REDISCLOUD_ZONE_ACL_CONFIG_TOKEN) private readonly config: RedisCloudZoneAclConfig) {}

  async resolveSubscriptionId(name: string): Promise<number> {
    const response = await this.request('GET', '/subscriptions');
    const parsed = SubscriptionListSchema.parse(response);
    const match = parsed.subscriptions.find((subscription) => subscription.name === name);
    if (!match) {
      this.logger.warn(`RedisCloud subscription "${name}" not found`);
      throw new BadGatewayException({ message: 'RedisCloud subscription not found' });
    }
    return match.id;
  }

  async resolveDatabaseId(subscriptionId: number, name: string): Promise<number> {
    const response = await this.request('GET', `/subscriptions/${subscriptionId}/databases`);
    const parsed = DatabaseListSchema.parse(response);
    const databases = parsed.subscription.flatMap((entry) => entry.databases);
    const match = databases.find((database) => database.name === name);
    if (!match) {
      this.logger.warn(`RedisCloud database "${name}" not found in subscription ${subscriptionId}`);
      throw new BadGatewayException({ message: 'RedisCloud database not found' });
    }
    return match.id;
  }

  async createAclRule(name: string, redisRule: string): Promise<number> {
    return this.createResource('POST', '/acl/redisRules', { name, redisRule });
  }

  async createAclRole(name: string, ruleName: string, subscriptionId: number, databaseId: number): Promise<number> {
    return this.createResource('POST', '/acl/roles', {
      name,
      redisRules: [{ ruleName, databases: [{ subscriptionId, databaseId }] }],
    });
  }

  async createAclUser(name: string, role: string, password: string): Promise<number> {
    return this.createResource('POST', '/acl/users', { name, role, password });
  }

  async deleteAclUser(userId: number): Promise<void> {
    await this.deleteResource(`/acl/users/${userId}`);
  }

  async deleteAclRole(roleId: number): Promise<void> {
    await this.deleteResource(`/acl/roles/${roleId}`);
  }

  async deleteAclRule(ruleId: number): Promise<void> {
    await this.deleteResource(`/acl/redisRules/${ruleId}`);
  }

  private async createResource(method: string, path: string, body: unknown): Promise<number> {
    const submitted = TaskEnvelopeSchema.parse(await this.request(method, path, body));
    const completed = await this.awaitTask(submitted, path);
    const resourceId = completed.response?.resourceId ?? completed.response?.resource?.id;
    if (resourceId === undefined) {
      this.logger.warn(`RedisCloud task ${completed.taskId} for ${path} completed without a resource id`);
      throw new BadGatewayException({ message: 'RedisCloud task completed without a resource id' });
    }
    return resourceId;
  }

  private async deleteResource(path: string): Promise<void> {
    const result = await this.request('DELETE', path, undefined, { tolerateNotFound: true });
    if (result === null) {
      return;
    }
    await this.awaitTask(TaskEnvelopeSchema.parse(result), path, { tolerateNotFound: true });
  }

  private async awaitTask(
    task: TaskEnvelope,
    path: string,
    opts?: { tolerateNotFound?: boolean },
  ): Promise<TaskEnvelope> {
    let current = task;
    for (let attempt = 0; ; attempt += 1) {
      if (current.status === TaskStatus.ProcessingCompleted) {
        return current;
      }
      if (current.status === TaskStatus.ProcessingError) {
        const detail = current.response?.error?.description ?? current.description ?? 'unknown';
        if (opts?.tolerateNotFound && isNotFoundTaskError(current)) {
          this.logger.log(`RedisCloud ${path} already absent (${detail}); treating deletion as success`);
          return current;
        }
        this.logger.warn(`RedisCloud task ${current.taskId} for ${path} failed: ${detail}`);
        throw new BadGatewayException({ message: 'RedisCloud task failed' });
      }
      if (attempt >= TASK_POLL_MAX_ATTEMPTS) {
        break;
      }
      await this.sleep(TASK_POLL_INTERVAL_MS);
      current = TaskEnvelopeSchema.parse(await this.request('GET', `/tasks/${current.taskId}`));
    }
    this.logger.warn(`RedisCloud task ${current.taskId} for ${path} did not complete in time`);
    throw new BadGatewayException({ message: 'RedisCloud task timed out' });
  }

  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    opts?: { tolerateNotFound?: boolean },
  ): Promise<unknown> {
    const url = `${this.config.apiBaseUrl}${path}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-api-key': this.config.apiKey,
          'x-api-secret-key': this.config.apiSecret,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(
        `RedisCloud ${method} ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadGatewayException({ message: 'RedisCloud is unreachable' });
    }

    if (response.status === 404 && opts?.tolerateNotFound) {
      return null;
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.warn(`RedisCloud ${method} ${path} failed (${response.status}): ${detail.slice(0, 500)}`);
      throw new BadGatewayException({ message: 'RedisCloud request failed' });
    }

    const raw = await response.text();
    if (raw.length === 0) {
      return null;
    }

    try {
      return JSON.parse(raw);
    } catch {
      throw new BadGatewayException({ message: 'RedisCloud returned a malformed response' });
    }
  }
}
