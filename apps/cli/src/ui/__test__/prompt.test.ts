import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@clack/prompts', () => ({
  confirm: vi.fn(async () => true),
  isCancel: vi.fn(() => false),
  cancel: vi.fn(),
}));

vi.mock('../format.js', () => ({
  fail: vi.fn(() => {
    throw new Error('FAIL_CALLED');
  }),
}));

import * as p from '@clack/prompts';
import { fail } from '../format.js';
import { confirmOrExit } from '../prompt.js';

describe('confirmOrExit', () => {
  const originalIsTTY = process.stdin.isTTY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.stdin.isTTY = true;
  });

  afterEach(() => {
    process.stdin.isTTY = originalIsTTY;
  });

  it('with stdin not a terminal: fails fast instead of starting the prompt', async () => {
    process.stdin.isTTY = false;
    await expect(confirmOrExit('Delete webhook w1?')).rejects.toThrow('FAIL_CALLED');
    expect(fail).toHaveBeenCalledWith('Refusing to continue without --force: stdin is not a terminal.');
    expect(p.confirm).not.toHaveBeenCalled();
  });

  it('with stdin a terminal: asks for confirmation and continues when confirmed', async () => {
    await confirmOrExit('Delete webhook w1?');
    expect(p.confirm).toHaveBeenCalledWith({ message: 'Delete webhook w1?', initialValue: false });
    expect(fail).not.toHaveBeenCalled();
  });
});
