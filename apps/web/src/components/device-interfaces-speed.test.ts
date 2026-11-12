// The bulk editor flags a zero speed inline, since the contract now rejects it with a 400 on save.
import { describe, expect, it } from 'vitest';
import { fieldErrors } from './device-interfaces.utils';

const errorsFor = (speed: string) => fieldErrors('eth0', '', speed, '', new Map([['eth0', 1]]), new Map());

describe('fieldErrors speed', () => {
  it.each(['0', '-1'])('flags speed %j', (speed) => {
    expect(errorsFor(speed).speed).toBe('Invalid number');
  });

  it.each(['', '1', '100000'])('accepts speed %j', (speed) => {
    expect(errorsFor(speed).speed).toBeUndefined();
  });
});
