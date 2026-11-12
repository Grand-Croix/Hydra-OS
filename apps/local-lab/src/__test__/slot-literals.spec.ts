import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = join(__dirname, '..', '..', '..', '..');
const SLOT_AWARE = [
  'Taskfile.yml',
  'apps/local-sim/scripts/tasks/fleet-consoles.sh',
  'apps/local-lab/src/test/test.service.ts',
  'apps/local-lab-web/src/lib/wiki/how-to.tsx',
];
const SLOT_ZERO_LITERAL = /localhost:(3000|3002|5175|8000)\b|:-(3000|3002|5175|8000)\b|local\/state\/logs/;

const offenders = (file: string, text: string): string[] =>
  text
    .split('\n')
    .map((line, i) => ({ line, at: `${file}:${i + 1}` }))
    .filter(({ line }) => SLOT_ZERO_LITERAL.test(line) && !line.includes('slot 0'))
    .map(({ at, line }) => `${at}  ${line.trim()}`);

describe('slot-aware operator surfaces', () => {
  it('no slot-0 literal in the slot-aware files', () => {
    expect(offenders('fixture', 'echo "http://localhost:3002"\ntail "$HOME/.local/share/local/state/logs/x.log"')).toHaveLength(2);
    expect(offenders('fixture', 'echo "slot 0 keeps http://localhost:3000"')).toEqual([]);

    const found = SLOT_AWARE.flatMap((file) => offenders(file, readFileSync(join(REPO, file), 'utf8')));
    expect(found).toEqual([]);
  });
});
