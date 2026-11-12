import { describe, expect, it } from 'vitest';
import { envTemplateKeys, envTemplateStaticKeys } from '../env-template';

const template = [
  'HH_ENV={{ env "NOMAD_META_env" }}',
  'REDIS_URL=redis://127.0.0.1:6379',
  'EMPTY=',
  '# note',
  'lower=x',
].join('\n');

describe('env template parsers', () => {
  it('keeps the static values and drops the templated ones', () => {
    expect(envTemplateStaticKeys(template)).toEqual({ REDIS_URL: 'redis://127.0.0.1:6379', EMPTY: '' });
  });

  it('lists every key, templated or not', () => {
    expect([...envTemplateKeys(template)]).toEqual(['HH_ENV', 'REDIS_URL', 'EMPTY']);
  });
});
