import { envParsed, type EnvDefault } from './env-default';

const OPERATOR_ORG_ID_ENV = 'HYDRAOS_OPERATOR_ORG_ID';

/** Environment default for a setting that holds the operator organization id; a blank value counts as unset. */
export function operatorOrgIdDefault(): EnvDefault<string> {
  return envParsed(OPERATOR_ORG_ID_ENV, (raw) => raw.trim() || undefined, '');
}

/** The operator organization id that `env` holds; a blank value counts as unset. */
export function operatorOrgIdFrom(env: Readonly<Record<string, string | undefined>>): string | undefined {
  return env[OPERATOR_ORG_ID_ENV]?.trim() || undefined;
}
