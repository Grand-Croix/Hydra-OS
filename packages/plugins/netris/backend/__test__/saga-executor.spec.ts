import { Logger } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { SagaExecutor } from '../saga-executor';

const logger = new Logger('saga-test');

describe('SagaExecutor', () => {
  it('runs all steps in order when none fail', async () => {
    const calls: string[] = [];
    await new SagaExecutor(logger).run([
      { name: 'a', execute: async () => void calls.push('a') },
      { name: 'b', execute: async () => void calls.push('b') },
    ]);
    expect(calls).toEqual(['a', 'b']);
  });

  it('compensates completed steps in reverse on failure, then rethrows', async () => {
    const calls: string[] = [];
    const run = new SagaExecutor(logger).run([
      { name: 'a', execute: async () => void calls.push('exec:a'), compensate: async () => void calls.push('comp:a') },
      { name: 'b', execute: async () => void calls.push('exec:b'), compensate: async () => void calls.push('comp:b') },
      {
        name: 'c',
        execute: async () => {
          calls.push('exec:c');
          throw new Error('boom');
        },
        compensate: async () => void calls.push('comp:c'),
      },
    ]);

    await expect(run).rejects.toThrow('boom');
    expect(calls).toEqual(['exec:a', 'exec:b', 'exec:c', 'comp:b', 'comp:a']);
  });

  it('continues compensating even if one compensation throws', async () => {
    const calls: string[] = [];
    const run = new SagaExecutor(logger).run([
      { name: 'a', execute: async () => {}, compensate: async () => void calls.push('comp:a') },
      {
        name: 'b',
        execute: async () => {},
        compensate: async () => {
          throw new Error('comp-fail');
        },
      },
      {
        name: 'c',
        execute: async () => {
          throw new Error('boom');
        },
      },
    ]);

    await expect(run).rejects.toThrow('boom');
    expect(calls).toEqual(['comp:a']);
  });
});
