import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BMC_CRED_RE, CAPS, MAC_RE, NAME_MAX_LEN, NAME_RE } from '@repo/local-lab-contract';

const SCHEMA_PY = join(__dirname, '..', '..', '..', '..', 'local-sim', 'scripts', 'local', 'schema.py');
const source = readFileSync(SCHEMA_PY, 'utf8');

function pythonPattern(name: string): string {
  const match = source.match(new RegExp(`^${name} = re\\.compile\\(r"(.+)"\\)$`, 'm'));
  if (!match) throw new Error(`${name} not found in ${SCHEMA_PY}`);
  return match[1].replace(/\\Z$/, '$');
}

function pythonInt(name: string): number {
  const match = source.match(new RegExp(`^${name} = (\\d+)$`, 'm'));
  if (!match) throw new Error(`${name} not found in ${SCHEMA_PY}`);
  return Number(match[1]);
}

function pythonCaps(): Record<string, number> {
  const match = source.match(/^CAPS = \{(.*)\}$/m);
  if (!match) throw new Error(`CAPS not found in ${SCHEMA_PY}`);
  return Object.fromEntries([...match[1].matchAll(/"(\w+)": (\d+)/g)].map(([, key, value]) => [key, Number(value)]));
}

describe('fleet-rules parity with the python simulator engine', () => {
  it.each([
    ['NAME_RE', NAME_RE],
    ['MAC_RE', MAC_RE],
    ['BMC_CRED_RE', BMC_CRED_RE],
  ])('%s matches schema.py, an unflagged JS $ standing for python \\Z', (name, re) => {
    expect(re.source).toBe(pythonPattern(name));
    expect(re.flags).toBe('');
  });

  it('NAME_MAX_LEN matches schema.py', () => {
    expect(NAME_MAX_LEN).toBe(pythonInt('NAME_MAX_LEN'));
  });

  it('CAPS matches schema.py', () => {
    expect(CAPS).toEqual(pythonCaps());
  });
});
