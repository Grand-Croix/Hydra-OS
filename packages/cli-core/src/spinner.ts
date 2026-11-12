import chalk from 'chalk';
import ora, { type Ora } from 'ora';
import { getErrorMessage } from './output.js';

// A TTY that reports zero columns (a PTY with no window size) makes ora's line-clear
// math divide by zero, so its synchronous clear() loops over Infinity lines and never
// returns. Fall back to a static line there instead of hanging the event loop.
// Mirrored in apps/cli/src/ui/spinner.ts — keep the zero-column guard in sync.
function startSpinner(text: string): Ora {
  if (process.stderr.isTTY && process.stderr.columns === 0) {
    return ora({ text, isEnabled: false }).start();
  }
  return ora(text).start();
}

export async function withSpinner<T>(
  message: string,
  fn: () => Promise<T>,
  opts?: { onError?: (err: unknown) => never | void },
): Promise<T> {
  const spinner = startSpinner(message);
  try {
    const result = await fn();
    spinner.stop();
    return result;
  } catch (err) {
    spinner.fail(chalk.red(getErrorMessage(err)));
    if (opts?.onError) {
      opts.onError(err);
    }
    process.exit(1);
  }
}
