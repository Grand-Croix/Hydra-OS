import { envTemplateKeys } from '@repo/utils';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect } from 'vitest';

export const nomadDir = resolve(__dirname, '../../../../../nomad');
export const hasTemplate = (name: string) => existsSync(resolve(nomadDir, name));
export const readTemplate = (name: string) => readFileSync(resolve(nomadDir, name), 'utf8');
export const readTemplateIfPresent = (name: string) => (hasTemplate(name) ? readTemplate(name) : '');

export function groupBody(job: string, name: string): string {
  const start = job.indexOf(`group "${name}"`);
  const next = job.indexOf('\n  group "', start + 1);
  return job.slice(start, next === -1 ? undefined : next);
}

export function expectCarriesAllReleaseKeys(template: string): void {
  const release = envTemplateKeys(readTemplate('brokkr.env.tpl'));
  const keys = envTemplateKeys(template);
  for (const key of release) {
    expect(keys.has(key), key).toBe(true);
  }
}
