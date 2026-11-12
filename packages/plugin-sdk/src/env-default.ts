import { z } from 'zod';

export type EnvDefault<T> = (() => T) & {
  readonly envNames: readonly string[];
  /** the variable that supplies the value in `env`, or `undefined` when the fallback does.
   * @experimental */
  source?: (env?: Readonly<Record<string, string | undefined>>) => string | undefined;
};

export function envParsed<T>(
  names: string | readonly string[],
  parse: (raw: string) => T | undefined,
  fallback: T,
  options?: { readonly keepEmpty?: boolean },
): EnvDefault<T> {
  const envNames: readonly string[] = Object.freeze(typeof names === 'string' ? [names] : [...names]);
  const pick = (env: Readonly<Record<string, string | undefined>>): { name: string; value: T } | undefined => {
    for (const name of envNames) {
      const raw = env[name];
      if (raw === undefined || (raw === '' && options?.keepEmpty !== true)) continue;
      const value = parse(raw);
      if (value !== undefined) return { name, value };
    }
    return undefined;
  };
  const read = (): T => {
    const picked = pick(process.env);
    return picked === undefined ? fallback : picked.value;
  };
  // a parse that throws supplies no value; the read rethrows it, and the settings parse reports it
  const source = (env: Readonly<Record<string, string | undefined>> = process.env): string | undefined => {
    try {
      return pick(env)?.name;
    } catch {
      return undefined;
    }
  };
  return Object.assign(read, { envNames, source });
}

export function envDefault(names: string | readonly string[], fallback = ''): EnvDefault<string> {
  return envParsed(names, (raw) => raw, fallback);
}

function isEnvDefault(value: unknown): value is EnvDefault<unknown> {
  return (
    typeof value === 'function' &&
    'envNames' in value &&
    Array.isArray(value.envNames) &&
    value.envNames.every((name) => typeof name === 'string')
  );
}

function visitEnvDefaults(schema: z.ZodTypeAny, onDefault: (envDefault: EnvDefault<unknown>) => void): void {
  const visit = (node: z.ZodTypeAny): void => {
    if (node instanceof z.ZodObject) {
      for (const field of Object.values<z.ZodTypeAny>(node.shape)) visit(field);
    } else if (node instanceof z.ZodEffects) {
      visit(node.innerType());
    } else if (node instanceof z.ZodPipeline) {
      visit(node._def.in);
      visit(node._def.out);
    } else if (node instanceof z.ZodOptional || node instanceof z.ZodNullable) {
      visit(node.unwrap());
    } else if (node instanceof z.ZodDefault) {
      const defaultValue: unknown = node._def.defaultValue;
      if (isEnvDefault(defaultValue)) onDefault(defaultValue);
      visit(node.removeDefault());
    }
  };
  visit(schema);
}

export function collectEnvNames(schema: z.ZodTypeAny, options?: { readonly primaryOnly?: boolean }): string[] {
  const names = new Set<string>();
  visitEnvDefaults(schema, ({ envNames }) =>
    (options?.primaryOnly === true ? envNames.slice(0, 1) : envNames).forEach((name) => names.add(name)),
  );
  return [...names];
}

/** the variables that supply a value in `env`, one for each env default of the schema that does not fall back.
 * @experimental */
export function collectEnvSources(
  schema: z.ZodTypeAny,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string[] {
  const names = new Set<string>();
  visitEnvDefaults(schema, (envDefault) => {
    const name = envDefault.source?.(env);
    if (name !== undefined) names.add(name);
  });
  return [...names];
}
