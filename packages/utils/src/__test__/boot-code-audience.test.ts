import { describe, expect, it } from 'vitest';
import { BOOT_CODES } from '../boot-codes';

const LOCAL_TOOLING =
  /control center|task up|local[- ]?(lab|sim)|sim seed|simulated|fleet configuration|re-?seed|Storage page|bare-metal plane/i;

describe('BOOT_CODES audience', () => {
  it.each(Object.values(BOOT_CODES))('$code names no local-dev tooling in its title or remedy', (spec) => {
    expect(`${spec.title} ${spec.remedy}`).not.toMatch(LOCAL_TOOLING);
  });
});
