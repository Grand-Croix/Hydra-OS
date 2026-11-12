import { NICKNAME_DISALLOWED_PATTERNS } from '@repo/api-client';

// Operator-supplied and rendered in the browser — strip HTML / entity / Unicode-direction characters usable for spoofing.
export function sanitizeNickname(nickname: string): string {
  return NICKNAME_DISALLOWED_PATTERNS.reduce<string>((value, pattern) => value.replace(pattern, ''), nickname);
}
