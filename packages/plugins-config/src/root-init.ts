// the generator and plugins-root.mjs load this .ts source before tsc, so it imports nothing relative at runtime.

export const OVERRIDES_BEGIN = '  # BEGIN shared with the hub: pnpm plugins:root init rewrites the lines up to END';
export const OVERRIDES_END = '  # END shared with the hub';

const HEADER = [
  '# The operator root for community plugins. Add one with: pnpm --dir <this directory> add --save-exact <package>@<version>',
  '# The hub shares one copy of each package below with every plugin, so this install must not hold another.',
  '# Keep your own overrides below the END line, and patches under patchedDependencies.',
];

export function rootPackageJson(): string {
  return `${JSON.stringify({ name: 'hydraos-operator-plugins', private: true, dependencies: {} }, null, 2)}\n`;
}

export function rootWorkspaceYaml(existing: string | undefined, names: readonly string[]): string {
  const block = [OVERRIDES_BEGIN, ...names.map((name) => `  '${name}': '-'`), OVERRIDES_END];
  if (existing === undefined) return [...HEADER, 'overrides:', ...block, ''].join('\n');
  const lines = existing.split('\n');
  const begin = lines.indexOf(OVERRIDES_BEGIN);
  const end = lines.indexOf(OVERRIDES_END);
  if (begin === -1 || end < begin) {
    throw new Error(
      `pnpm-workspace.yaml has no shared-package block; add these lines under overrides:\n${block.join('\n')}`,
    );
  }
  return [...lines.slice(0, begin), ...block, ...lines.slice(end + 1)].join('\n');
}
