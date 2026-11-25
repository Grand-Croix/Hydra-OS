import { LogLevel } from '@nestjs/common';

import { resolveNestLogLevels } from '@repo/utils';

export function getLogLevels(): LogLevel[] {
  const levels = resolveNestLogLevels(process.env.LOG_LEVEL || 'log');

  if (!levels) {
    console.warn(`[LogLevels] Unknown LOG_LEVEL "${process.env.LOG_LEVEL}", defaulting to "log"`);
    return resolveNestLogLevels('log')!;
  }

  return levels;
}
