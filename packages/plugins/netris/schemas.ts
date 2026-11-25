import { envDefault } from '@hydrahost/plugin-sdk';
import { z } from 'zod';

export const NetrisConfigSchema = z
  .object({
    apiUrl: z
      .string()
      .url()
      .default(envDefault('NETRIS_API_URL', 'http://127.0.0.1:9999'))
      .describe('Netris controller base URL (NETRIS_API_URL).'),
    username: z.string().default(envDefault('NETRIS_USERNAME')).describe('Netris API username (NETRIS_USERNAME).'),
    password: z.string().default(envDefault('NETRIS_PASSWORD')).describe('Netris API password (NETRIS_PASSWORD).'),
    allocationCidr: z
      .string()
      .default('172.16.0.0/12')
      .describe('Customer VPC allocation supernet created in Netris + IPAM.'),
    subnetCidr: z.string().default('172.16.0.0/21').describe('Customer VPC primary subnet carved from the allocation.'),
    gatewayIp: z.string().default('172.16.0.1').describe('Default gateway IP for the VPC subnet.'),
  })
  .describe('netris plugin settings.');

export type NetrisConfig = z.infer<typeof NetrisConfigSchema>;
