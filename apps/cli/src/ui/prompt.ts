import * as p from '@clack/prompts';

import { fail } from './format.js';

export function prompt<T>(result: T | symbol): T {
  if (p.isCancel(result)) {
    p.cancel('Cancelled');
    process.exit(0);
  }
  return result;
}

export async function confirmOrExit(message: string, initialValue = false): Promise<void> {
  if (!process.stdin.isTTY) fail('Refusing to continue without --force: stdin is not a terminal.');
  const confirmed = prompt(await p.confirm({ message, initialValue }));
  if (!confirmed) {
    p.cancel('Cancelled');
    process.exit(0);
  }
}
