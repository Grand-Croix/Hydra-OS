import { z } from 'zod';

// Mirrors the bridge's redfishMetricsResponseSchema (monitoring.schema.ts): the raw Redfish JSON body.
export const redfishMetricsResponseSchema = z.record(z.unknown());

// Mirrors the bridge's ipmiMetricsResponseSchema: a single ipmitool command result.
export const ipmiMetricsResponseSchema = z.object({
  result: z.enum(['success', 'failure']),
  response: z.string(),
  command: z.array(z.string()).nullish(),
  target_ip: z.string().nullish(),
  cipher_used: z.number().int().nullish(),
});

export type IpmiMetricsResponse = z.infer<typeof ipmiMetricsResponseSchema>;
