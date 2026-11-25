import { describe, expect, it } from 'vitest';
import { resolveOperatorNetplanOverride } from '../netplan-override';

describe('resolveOperatorNetplanOverride', () => {
  it.each([
    ['nothing set', {}, null],
    ['null on both', { netplanOverride: null, server: { netplanOverride: null } }, null],
    ['no server row', { netplanOverride: 'device-yaml', server: null }, 'device-yaml'],
    ['server only', { server: { netplanOverride: 'server-yaml' } }, 'server-yaml'],
    [
      'server over device',
      { netplanOverride: 'device-yaml', server: { netplanOverride: 'server-yaml' } },
      'server-yaml',
    ],
    [
      'device when server is null',
      { netplanOverride: 'device-yaml', server: { netplanOverride: null } },
      'device-yaml',
    ],
    ['blank on its own', { server: { netplanOverride: '  \n' } }, null],
    ['blank server shadowing device', { netplanOverride: 'device-yaml', server: { netplanOverride: '  \n' } }, null],
    ['empty string server shadowing device', { netplanOverride: 'device-yaml', server: { netplanOverride: '' } }, null],
  ])('%s', (_name, device, expected) => {
    expect(resolveOperatorNetplanOverride(device)).toBe(expected);
  });

  it('returns the override untrimmed', () => {
    expect(resolveOperatorNetplanOverride({ server: { netplanOverride: ' a: 1\n' } })).toBe(' a: 1\n');
  });
});
