import { run } from '../exec';

// Two processes, not a shell pipe: a pipeline reports only jc's status, and jc answers empty input
// with `{}`, so a failing efibootmgr would read back as an empty boot menu. Returns jc's stdout;
// callers own the JSON parse so their schemas and error messages stay their own.
export async function runEfibootmgrViaJc(args: readonly string[]): Promise<string> {
  const eb = await run('efibootmgr', [...args], { timeout_ms: 15_000 });
  if (eb.exit_code !== 0) {
    throw new Error(`${['efibootmgr', ...args].join(' ')} failed (exit=${eb.exit_code}): ${eb.stderr.trim()}`);
  }
  const jcRes = await run('jc', ['--efibootmgr'], { stdin: eb.stdout, timeout_ms: 15_000 });
  if (jcRes.exit_code !== 0) {
    throw new Error(`jc --efibootmgr failed (exit=${jcRes.exit_code}): ${jcRes.stderr.trim()}`);
  }
  return jcRes.stdout;
}
