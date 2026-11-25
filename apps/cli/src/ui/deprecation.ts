import type { Command } from 'commander';

// A fresh program is built for each invocation, so keying on the root command gives one notice per run.
const warned = new WeakSet<Command>();

function rootOf(cmd: Command): Command {
  let root = cmd;
  while (root.parent) root = root.parent;
  return root;
}

function pathOf(cmd: Command, leaf: string): string {
  const parts = [leaf];
  for (let p = cmd.parent; p?.parent; p = p.parent) parts.unshift(p.name());
  return [rootOf(cmd).name(), ...parts].join(' ');
}

/**
 * Warns once per invocation when a command is reached through a retired alias. The retired word is
 * read from the parent's parsed args, so the parent must declare no positional arguments of its own.
 * The notice goes to stderr, so stdout and the `--json` bytes stay unchanged.
 */
export function deprecateAlias(cmd: Command, alias: string): void {
  cmd.hook('preAction', () => {
    if (cmd.parent?.args?.[0] !== alias) return;
    const root = rootOf(cmd);
    if (warned.has(root)) return;
    warned.add(root);
    process.stderr.write(`  Deprecated: "${pathOf(cmd, alias)}" is retired. Use "${pathOf(cmd, cmd.name())}".\n`);
  });
}
