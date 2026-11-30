import { redfishTlsVerifyFrom } from '@repo/monitoring-common';
import { z } from 'zod';

// python int() parity, as zctrl-network/network.config.ts declared this variable before the move
const STRICT_INT_PATTERN = /^\s*[+-]?\d+(?:_\d+)*\s*$/;

const portVar = z.string().regex(STRICT_INT_PATTERN, 'invalid integer').optional();

// the pattern admits PEP-515 underscores that parseInt would truncate at the first one
const parsePort = (value: string | undefined, fallback: number): number =>
  value === undefined ? fallback : Number.parseInt(value.replace(/_/g, ''), 10);

const envSchema = z.object({
  BROKKR_ENV: z.string().optional(),
  HH_ENV: z.string().optional(),
  ENVIRONMENT: z.string().optional(),
  LOCAL_SIMULATION_ENABLED: z.string().optional(),
  NETWORK_REDFISH_PORT: portVar,
  SIM_REDFISH_PORT: portVar,
  SIM_BMC_CIDR: z.string().optional(),
  REDFISH_TLS_VERIFY: z.string().optional(),
});

export interface RedfishConfig {
  hydraOsEnv: string;
  localSimulationEnabled: boolean;
  realRedfishPort: number;
  simRedfishPort: number;
  simBmcCidr: string | null;
  tlsVerify: boolean;
}

export function buildRedfishConfig(env: NodeJS.ProcessEnv = process.env): RedfishConfig {
  const parsed = envSchema.parse(env);
  return {
    hydraOsEnv: parsed.BROKKR_ENV ?? parsed.HH_ENV ?? parsed.ENVIRONMENT ?? '',
    localSimulationEnabled: (parsed.LOCAL_SIMULATION_ENABLED ?? 'false').toLowerCase() === 'true',
    realRedfishPort: parsePort(parsed.NETWORK_REDFISH_PORT, 443),
    simRedfishPort: parsePort(parsed.SIM_REDFISH_PORT, 8443),
    simBmcCidr: parsed.SIM_BMC_CIDR ?? null,
    tlsVerify: redfishTlsVerifyFrom(parsed.REDFISH_TLS_VERIFY),
  };
}

export function isRedfishTlsVerificationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return buildRedfishConfig(env).tlsVerify;
}

export const redfishRejectUnauthorized = isRedfishTlsVerificationEnabled;

export function redfishTlsVerificationDisabledReason(_env: NodeJS.ProcessEnv = process.env): string {
  return 'REDFISH_TLS_VERIFY is not set';
}

export function redfishTlsVerificationDisabledMessage(host?: string, env: NodeJS.ProcessEnv = process.env): string {
  const target = host ? ` for BMC ${host}` : '';
  return (
    `Redfish TLS certificate verification is DISABLED${target}; BMC credentials and responses are ` +
    `exposed to MITM on the OOB network. Verification is off because ${redfishTlsVerificationDisabledReason(env)}. ` +
    `Set REDFISH_TLS_VERIFY=true to enable verification for a CA-trusted BMC fleet.`
  );
}

let warnedTlsVerificationDisabled = false;
export function warnRedfishTlsVerificationDisabledOnce(
  log: (message: string) => void,
  host?: string,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (warnedTlsVerificationDisabled) return;
  warnedTlsVerificationDisabled = true;
  log(redfishTlsVerificationDisabledMessage(host, env));
}

export function resetRedfishTlsVerificationDisabledWarningForTest(): void {
  warnedTlsVerificationDisabled = false;
}

export { isTlsCertVerificationError, redfishTlsVerificationFailureHint } from '@repo/monitoring-common';

export function getHydraOsEnv(env: NodeJS.ProcessEnv = process.env): string {
  return buildRedfishConfig(env).hydraOsEnv;
}

export function isLocalSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return buildRedfishConfig(env).localSimulationEnabled;
}
