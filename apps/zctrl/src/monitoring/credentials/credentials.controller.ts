import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';

import {
  bmcCredentialsRequestSchema,
  bmcCredentialsResponseSchema,
  snmpCredentialsRequestSchema,
  snmpCredentialsResponseSchema,
  type BmcCredentialsResponse,
  type SnmpCredentialsResponse,
} from '@repo/monitoring-common';
import { getDeviceSecretSourceOrThrow } from '../../composition/device-secret-source-holder.js';
import { getTelegrafCacheOrThrow } from '../../composition/telegraf-cache-holder.js';
import { apiDoc } from '../../docs/api-doc.js';
import { getCachedDeviceTelemetry } from '../common/active-devices.service.js';
import { resolveDeviceSnmpCredentials } from '../common/bmc-credentials-lookup.service.js';
import { isCredentialsCaller } from '../common/credentials-gate.js';
import { getDeviceCredentialResolver } from '../common/device-credential-resolver.service.js';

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
export class MonitoringCredentialsController {
  // telegraf-manager talks to BMCs itself and fetches the unsealed creds here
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
    // the same resolution the publisher uses, so the passphrases match the v3 parameters it pushed
    const telemetry = await getCachedDeviceTelemetry(getTelegrafCacheOrThrow(), parsed.data.device_id);
    const creds = await resolveDeviceSnmpCredentials(getDeviceSecretSourceOrThrow(), parsed.data.device_id, telemetry);
    if (creds?.version !== '3') {
      await reply.status(404).send({ error: `no SNMP v3 credentials for device_id ${parsed.data.device_id}` });
      return;
    }
    await reply
      .status(200)
      .send({ auth_pass: creds.v3.authPass, priv_pass: creds.v3.privPass ?? null } satisfies SnmpCredentialsResponse);
  }
}
