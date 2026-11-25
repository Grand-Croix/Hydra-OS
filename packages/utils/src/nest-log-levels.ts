// nest logger levels, least severe first
const ORDERED_LEVELS = ['verbose', 'debug', 'log', 'warn', 'error', 'fatal'] as const;

export type NestLogLevel = (typeof ORDERED_LEVELS)[number];

const LOG_LEVEL_ALIASES: Record<string, NestLogLevel> = {
  info: 'log',
  warning: 'warn',
};

// every name resolveNestLogLevels accepts
export const LOG_LEVEL_NAMES: readonly string[] = [...ORDERED_LEVELS, ...Object.keys(LOG_LEVEL_ALIASES)];

// levels a LOG_LEVEL name prints: itself and everything more severe, undefined for an unknown name
export function resolveNestLogLevels(raw: string): NestLogLevel[] | undefined {
  const normalized = raw.toLowerCase().trim();
  const index = ORDERED_LEVELS.findIndex((level) => level === (LOG_LEVEL_ALIASES[normalized] ?? normalized));
  return index === -1 ? undefined : ORDERED_LEVELS.slice(index);
}
