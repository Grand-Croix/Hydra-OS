import { describe, expect, it } from 'vitest';
import { createProgram } from '../../program.js';
import { walkTree } from '../walk.js';

// The completion tree is built from the registered commands, so a renamed command leaks or vanishes here first.
describe('completion follows the renamed command', () => {
  it('offers zctrls under dcim and keeps bridges as its alias', () => {
    const program = createProgram();
    const dcim = program.commands.find((c) => c.name() === 'dcim');
    const zctrls = dcim?.commands.find((c) => c.name() === 'zctrls');

    expect(zctrls).toBeDefined();
    expect(zctrls?.aliases()).toContain('bridges');
  });

  it('offers --filters hints for the canonical path and through the retired spelling', () => {
    const program = createProgram();

    expect(walkTree(program, ['dcim', 'zctrls', '--filters', ''])).toContain('type:eq:managed');
    expect(walkTree(program, ['dcim', 'bridges', '--filters', ''])).toContain('type:eq:managed');
  });
});
