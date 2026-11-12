import { describe, expect, it } from 'vitest';

import { MAX_CONSOLE_DIMENSION } from '../constants';

// Pin shared constants so one copy cannot silently drift from the other.
describe('utils constants', () => {
  it('pins MAX_CONSOLE_DIMENSION as the PTY geometry ceiling', () => {
    expect(MAX_CONSOLE_DIMENSION).toBe(0xffff);
  });
});
