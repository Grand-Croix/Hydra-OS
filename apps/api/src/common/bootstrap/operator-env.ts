import { operatorOrgIdFrom } from '@hydrahost/plugin-sdk';

type Env = Readonly<Record<string, string | undefined>>;

function trimmed(env: Env, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

/** The operator organization id from `HYDRAOS_OPERATOR_ORG_ID`; a blank value counts as unset. */
export function operatorOrgId(env: Env): string | undefined {
  return operatorOrgIdFrom(env);
}

/** The operator organization name from `HYDRAOS_OPERATOR_ORG_NAME`; a blank value counts as unset. */
export function operatorOrgName(env: Env): string | undefined {
  return trimmed(env, 'HYDRAOS_OPERATOR_ORG_NAME');
}

/** The first-boot operator email from `HYDRAOS_OPERATOR_EMAIL`; a blank value counts as unset. */
export function operatorEmail(env: Env): string | undefined {
  return trimmed(env, 'HYDRAOS_OPERATOR_EMAIL');
}

/** The first-boot operator password from `HYDRAOS_OPERATOR_PASSWORD`; a blank value counts as unset. */
export function operatorPassword(env: Env): string | undefined {
  return trimmed(env, 'HYDRAOS_OPERATOR_PASSWORD');
}
