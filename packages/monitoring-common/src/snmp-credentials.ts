import { z } from 'zod';

// mirrors the hub's SnmpV3SecretSchema, which validates on write; this only guards the opened plaintext
export const snmpV3CredentialsSchema = z
  .object({
    user: z.string().min(1),
    authProtocol: z.enum(['MD5', 'SHA', 'SHA224', 'SHA256', 'SHA384', 'SHA512']),
    authPass: z.string().min(1),
    privProtocol: z.enum(['DES', 'AES128', 'AES256']).optional(),
    privPass: z.string().min(1).optional(),
  })
  .strict();
export type SnmpV3Credentials = z.infer<typeof snmpV3CredentialsSchema>;

export const snmpV2cCredentialsSchema = z.object({ community: z.string().min(1) }).strict();

// the device's current SNMP secret; the hub keeps only one kind current at a time
export type DeviceSnmpCredentials =
  | { readonly version: '3'; readonly v3: SnmpV3Credentials }
  | { readonly version: '2c'; readonly community: string };

// what the bridge pushes to telegraf-manager: everything but the passphrases, which telegraf
// reads through the manager's secret store
export const snmpV3ParamsSchema = z.object({
  user: z.string().min(1),
  auth_protocol: snmpV3CredentialsSchema.shape.authProtocol,
  priv_protocol: snmpV3CredentialsSchema.shape.privProtocol.unwrap().nullable(),
});
export type SnmpV3Params = z.infer<typeof snmpV3ParamsSchema>;
