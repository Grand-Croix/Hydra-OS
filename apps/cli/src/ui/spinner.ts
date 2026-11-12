import ora, { type Ora } from 'ora';

// A TTY that reports zero columns (a PTY with no window size) makes ora's line-clear
// math divide by zero, so its synchronous clear() loops over Infinity lines and never
// returns. Fall back to a static line there instead of hanging the event loop.
// Mirrored in packages/cli-core/src/spinner.ts — keep the zero-column guard in sync.
export function startSpinner(text: string): Ora {
  if (process.stderr.isTTY && process.stderr.columns === 0) {
    return ora({ text, isEnabled: false }).start();
  }
  return ora(text).start();
}
