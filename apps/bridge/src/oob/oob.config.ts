import { z } from 'zod';

import { envInt } from '../common/env-utils';

const envSchema = z
  .object({
    DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS: envInt(20 * 60),
    DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS: envInt(90 * 60),
  })
  .superRefine((env, ctx) => {
    const stall = env.DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS;
    const absolute = env.DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS;
    if (stall <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS (${stall}) must be positive`,
      });
    } else if (absolute <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS (${absolute}) must be positive`,
      });
    } else if (absolute <= stall) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          `DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS (${absolute}) must be greater than ` +
          `DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS (${stall})`,
      });
    }
  });

export interface RedfishConfig {
  timeout: number;
  defaultContentType: string;
  dellBiosJobStallTimeoutSeconds: number;
  dellBiosJobAbsoluteTimeoutSeconds: number;
}

export function buildRedfishConfig(env: NodeJS.ProcessEnv = process.env): RedfishConfig {
  const parsed = envSchema.parse(env);
  return {
    timeout: 30,
    defaultContentType: 'application/json',
    dellBiosJobStallTimeoutSeconds: parsed.DELL_BIOS_JOB_STALL_TIMEOUT_SECONDS,
    dellBiosJobAbsoluteTimeoutSeconds: parsed.DELL_BIOS_JOB_ABSOLUTE_TIMEOUT_SECONDS,
  };
}

let cachedRedfish: RedfishConfig | null = null;

export function getRedfishConfig(): RedfishConfig {
  if (cachedRedfish === null) {
    cachedRedfish = buildRedfishConfig();
  }
  return cachedRedfish;
}

export function resetOobConfigForTests(): void {
  cachedRedfish = null;
}
