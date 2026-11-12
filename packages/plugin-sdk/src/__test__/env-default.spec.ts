import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { collectEnvNames, collectEnvSources, envDefault, envParsed } from '../env-default';

const FIRST = 'HYDRAOS_SDK_SPEC_FIRST';
const SECOND = 'HYDRAOS_SDK_SPEC_SECOND';

const parsePort = (raw: string): number | undefined => {
  const value = Number.parseInt(raw, 10);
  return Number.isNaN(value) ? undefined : value;
};

describe('envDefault', () => {
  beforeEach(() => {
    vi.stubEnv(FIRST, undefined);
    vi.stubEnv(SECOND, undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the first variable that is set', () => {
    vi.stubEnv(FIRST, 'one');
    vi.stubEnv(SECOND, 'two');

    expect(envDefault([FIRST, SECOND], 'fallback')()).toBe('one');
  });

  it('skips an empty first variable for the second', () => {
    vi.stubEnv(FIRST, '');
    vi.stubEnv(SECOND, 'two');

    expect(envDefault([FIRST, SECOND], 'fallback')()).toBe('two');
  });

  it('returns the fallback when none is set', () => {
    expect(envDefault([FIRST, SECOND], 'fallback')()).toBe('fallback');
  });

  it('returns an empty string when none is set and there is no fallback', () => {
    expect(envDefault(FIRST)()).toBe('');
  });

  it('reads the environment when called, not when created', () => {
    const read = envDefault(FIRST, 'fallback');
    vi.stubEnv(FIRST, 'later');

    expect(read()).toBe('later');
  });

  it('parses a value with envParsed', () => {
    vi.stubEnv(FIRST, '8443');

    expect(envParsed(FIRST, parsePort, 443)()).toBe(8443);
  });

  it('falls through when the parse returns undefined', () => {
    vi.stubEnv(FIRST, 'not-a-port');
    vi.stubEnv(SECOND, '9000');

    expect(envParsed([FIRST, SECOND], parsePort, 443)()).toBe(9000);
    expect(envParsed(FIRST, parsePort, 443)()).toBe(443);
  });

  it('returns a null that the parse produces instead of the fallback', () => {
    vi.stubEnv(FIRST, 'none');

    const parseLimit = (raw: string): number | null | undefined => (raw === 'none' ? null : parsePort(raw));

    expect(envParsed(FIRST, parseLimit, 10)()).toBeNull();
  });

  it('passes an empty value to the parse when keepEmpty is set', () => {
    vi.stubEnv(FIRST, '');
    vi.stubEnv(SECOND, 'a,b');

    const parseList = (raw: string): string[] => raw.split(',').filter((part) => part !== '');

    expect(envParsed([FIRST, SECOND], parseList, ['fallback'], { keepEmpty: true })()).toEqual([]);
  });

  it('still falls through an empty value when the parse returns undefined with keepEmpty', () => {
    vi.stubEnv(FIRST, '');
    vi.stubEnv(SECOND, '9000');

    expect(envParsed([FIRST, SECOND], parsePort, 443, { keepEmpty: true })()).toBe(9000);
  });

  it('collects the variable names inside a pipe', () => {
    const schema = z.object({
      region: z
        .string()
        .default(envDefault('SPEC_PIPE_REGION'))
        .transform((value) => value || undefined)
        .pipe(z.string().min(1).optional()),
      plain: z.string(),
    });

    expect(collectEnvNames(schema)).toEqual(['SPEC_PIPE_REGION']);
  });

  it('collects the variable names of a schema in declaration order', () => {
    const schema = z
      .object({
        apiKey: z.string().default(envDefault('SPEC_API_KEY')),
        plain: z.string(),
        connection: z
          .object({
            host: z.string().default(envDefault(['SPEC_HOST', 'SPEC_LEGACY_HOST'])),
            port: z.number().default(envParsed('SPEC_PORT', parsePort, 443)),
          })
          .refine((value) => value.port > 0),
        tuning: z.object({ retries: z.number().default(3) }).default({}),
        token: z.string().default(envDefault('SPEC_TOKEN')).optional(),
        region: z.string().default(envDefault(['SPEC_REGION', 'SPEC_API_KEY'])).nullable(),
      })
      .superRefine(() => undefined);

    expect(collectEnvNames(schema)).toEqual([
      'SPEC_API_KEY',
      'SPEC_HOST',
      'SPEC_LEGACY_HOST',
      'SPEC_PORT',
      'SPEC_TOKEN',
      'SPEC_REGION',
    ]);
  });

  it('collects only the first name of each default with primaryOnly', () => {
    const schema = z.object({
      baseUrl: z.string().default(envDefault(['SPEC_WEB_BASE_URL', 'SPEC_BASE_URL'])),
      apiKey: z.string().default(envDefault('SPEC_API_KEY')),
    });

    expect(collectEnvNames(schema, { primaryOnly: true })).toEqual(['SPEC_WEB_BASE_URL', 'SPEC_API_KEY']);
    expect(collectEnvNames(schema)).toEqual(['SPEC_WEB_BASE_URL', 'SPEC_BASE_URL', 'SPEC_API_KEY']);
  });

  it('names the first variable whose value parses as the source, and none when the fallback applies', () => {
    vi.stubEnv(FIRST, 'not-a-port');
    vi.stubEnv(SECOND, '9000');

    expect(envParsed([FIRST, SECOND], parsePort, 443).source?.()).toBe(SECOND);
    expect(envParsed(FIRST, parsePort, 443).source?.()).toBeUndefined();
  });

  it('names no source when the parse throws, while the read still throws', () => {
    vi.stubEnv(FIRST, 'a=1,a=2');

    const parseOnce = (raw: string): string => {
      throw new Error(`${raw} names a zone twice`);
    };

    expect(envParsed(FIRST, parseOnce, '').source?.()).toBeUndefined();
    expect(() => envParsed(FIRST, parseOnce, '')()).toThrow('names a zone twice');
  });

  it('names the source in the env that it is given', () => {
    expect(envDefault([FIRST, SECOND]).source?.({ [SECOND]: 'two' })).toBe(SECOND);
    expect(envDefault([FIRST, SECOND]).source?.({ [FIRST]: '' })).toBeUndefined();
  });

  it('collects the variables that supply a value, skipping a default that falls back', () => {
    const schema = z.object({
      port: z.number().default(envParsed(['SPEC_PORT', 'SPEC_ALT_PORT'], parsePort, 443)),
      token: z.string().default(envDefault('SPEC_TOKEN')),
      region: z.string().default(envDefault('SPEC_REGION')),
    });

    expect(collectEnvSources(schema, { SPEC_PORT: 'x', SPEC_ALT_PORT: '8443', SPEC_TOKEN: 't' })).toEqual([
      'SPEC_ALT_PORT',
      'SPEC_TOKEN',
    ]);
  });
});
