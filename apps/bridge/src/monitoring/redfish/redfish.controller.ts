import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  bmcCredentialsRequestSchema,
  bmcCredentialsResponseSchema,
  classifyRedfishStatus,
  snmpCredentialsRequestSchema,
  snmpCredentialsResponseSchema,
  type BmcCredentialsResponse,
  type SnmpCredentialsResponse,
} from '@repo/monitoring-common';
import { JobIdService } from '../../common/job-id.service.js';
import { extractJobIdFromRequest } from '../../common/middleware/job-id.middleware.js';
import { getDeviceSecretSourceOrThrow } from '../../composition/device-secret-source-holder.js';
import { apiDoc } from '../../docs/api-doc.js';
import { createRedfishProxyService, RedfishError } from '../../oob/redfish-proxy.service.js';
import { isCredentialsCaller } from '../common/credentials-gate.js';
import { getDeviceCredentialResolver, resolveMetricsTarget } from '../common/device-credential-resolver.service.js';
import { getMonitoringTierTracker } from '../common/monitoring-tier.js';
import { redfishMetricsRequestSchema, redfishMetricsResponseSchema } from '../monitoring.schema.js';

const AUTH_REJECTED_STATUSES = new Set<number>([401, 403]);

apiDoc({
  method: 'post',
  path: '/api/monitoring/redfish/metrics',
  summary: 'Collect Redfish metrics from a BMC',
  request: { name: 'RedfishMetricsRequest', schema: redfishMetricsRequestSchema },
  responses: {
    200: { name: 'RedfishMetricsResponse', schema: redfishMetricsResponseSchema, description: 'Redfish metrics' },
  },
});
apiDoc({
  method: 'post',
  path: '/api/monitoring/bmc/credentials',
  summary: 'Resolve BMC credentials for telegraf-manager',
  request: { name: 'BmcCredentialsRequest', schema: bmcCredentialsRequestSchema },
  responses: {
    200: { name: 'BmcCredentialsResponse', schema: bmcCredentialsResponseSchema, description: 'BMC credentials' },
  },
});
apiDoc({
  method: 'post',
  path: '/api/monitoring/snmp/credentials',
  summary: 'Resolve SNMP credentials for telegraf-manager',
  request: { name: 'SnmpCredentialsRequest', schema: snmpCredentialsRequestSchema },
  responses: {
    200: { name: 'SnmpCredentialsResponse', schema: snmpCredentialsResponseSchema, description: 'SNMP credentials' },
  },
});

@Controller()
export class MonitoringRedfishController {
  constructor(private readonly jobIdService: JobIdService) {}

  @Post('api/monitoring/redfish/metrics')
  async redfishMetrics(@Body() body: unknown, @Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, () => this.handle(body, jobId, reply));
  }

  // telegraf-manager talks to BMCs itself; it fetches creds here so the bridge stops relaying every GET
  @Post('api/monitoring/bmc/credentials')
  async bmcCredentials(@Body() body: unknown, @Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    if (!isCredentialsCaller(req)) {
      await reply.status(403).send({ error: 'credentials token required' });
      return;
    }
    const parsed = bmcCredentialsRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      await reply.status(400).send({ error: parsed.error.message });
      return;
    }
    const resolver = getDeviceCredentialResolver();
    if (parsed.data.refresh) resolver.invalidate(parsed.data.device_id);
    const creds = await resolver.resolve(parsed.data.device_id);
    if (creds === null) {
      await reply.status(404).send({ error: `no BMC credentials for device_id ${parsed.data.device_id}` });
      return;
    }
    await reply.status(200).send({
      bmc_ip: creds.bmcIp,
      username: creds.username,
      password: creds.password,
    } satisfies BmcCredentialsResponse);
  }

  // the manager serves these passphrases to telegraf's secret store; same token gate as bmc credentials
  @Post('api/monitoring/snmp/credentials')
  async snmpCredentials(@Body() body: unknown, @Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    if (!isCredentialsCaller(req)) {
      await reply.status(403).send({ error: 'credentials token required' });
      return;
    }
    const parsed = snmpCredentialsRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      await reply.status(400).send({ error: parsed.error.message });
      return;
    }
    const creds = await getDeviceSecretSourceOrThrow().getSnmpV3Secret(parsed.data.device_id);
    if (creds === null) {
      await reply.status(404).send({ error: `no SNMP v3 credentials for device_id ${parsed.data.device_id}` });
      return;
    }
    await reply
      .status(200)
      .send({ auth_pass: creds.authPass, priv_pass: creds.privPass ?? null } satisfies SnmpCredentialsResponse);
  }

  private async handle(body: unknown, jobId: string, reply: FastifyReply): Promise<void> {
    let deviceId: string | null = null;
    try {
      const parsed = redfishMetricsRequestSchema.safeParse(body ?? {});
      if (!parsed.success) {
        await reply.status(400).send({ error: parsed.error.message });
        return;
      }
      const req = parsed.data;
      deviceId = req.device_id ?? null;

      const resolved = await resolveMetricsTarget({
        deviceId: req.device_id ?? null,
        ip: req.bmc_ip ?? null,
        username: req.username ?? null,
        password: req.password ?? null,
      });
      let bmcIp = resolved.ip;
      let username = resolved.username;
      let password = resolved.password;
      const usedResolver = resolved.usedResolver;

      if (!(bmcIp && username && password)) {
        await reply.status(400).send({
          error: `could not resolve BMC credentials for device_id ${req.device_id ?? null}`,
        });
        return;
      }

      const buildPayload = (ip: string, user: string, pw: string): Record<string, unknown> => {
        const payload: Record<string, unknown> = {
          bmc_ip: ip,
          endpoint: req.endpoint,
          method: req.method,
          username: user,
          password: pw,
          port: req.port,
          protocol: req.protocol,
        };
        if (req.headers != null) {
          payload['headers'] = req.headers;
        }
        return payload;
      };

      const service = createRedfishProxyService(jobId);

      let result = await service.performRedfishOperation(buildPayload(bmcIp, username, password));

      if (AUTH_REJECTED_STATUSES.has(result.status) && usedResolver && req.device_id) {
        const resolver = getDeviceCredentialResolver();
        resolver.invalidate(req.device_id);
        const creds = await resolver.resolve(req.device_id);
        if (creds !== null) {
          bmcIp = creds.bmcIp;
          username = creds.username;
          password = creds.password;
          result = await service.performRedfishOperation(buildPayload(bmcIp, username, password));
        }
      }

      let data: unknown;
      try {
        data = JSON.parse(result.content.toString('utf8'));
      } catch {
        data = { raw: result.content.toString('utf8') };
      }

      if (deviceId !== null)
        getMonitoringTierTracker().record(deviceId, classifyRedfishStatus(result.status), Date.now());
      await reply.status(result.status).send(data);
    } catch (e) {
      if (deviceId !== null) getMonitoringTierTracker().record(deviceId, 'unreachable', Date.now());
      if (e instanceof RedfishError) {
        await reply.status(400).send({ error: e.message });
        return;
      }
      await reply.status(500).send({ error: 'Internal server error' });
    }
  }
}
