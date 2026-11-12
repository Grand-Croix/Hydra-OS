// the package that a bundled module id belongs to, and the directory of that copy.
function packageCopy(id: string): { name: string; dir: string } | undefined {
  // rollup's commonjs wrappers prefix the file path with \0, so a wrapper id names the same copy.
  const real = id.startsWith('\0') ? id.slice(1) : id;
  const path = real.split('?')[0] ?? real;
  const marker = '/node_modules/';
  const at = path.lastIndexOf(marker);
  if (at === -1) return undefined;
  const [first, second] = path.slice(at + marker.length).split('/');
  const name = first?.startsWith('@') ? (second === undefined ? undefined : `${first}/${second}`) : first;
  return name === undefined ? undefined : { name, dir: `${path.slice(0, at + marker.length)}${name}` };
}

// each shared package bundled from more than one directory, with those directories in order.
export function duplicateSharedPackages(moduleIds: Iterable<string>, names: readonly string[]): Map<string, string[]> {
  const shared = new Set(names);
  const copies = new Map<string, Set<string>>();
  for (const id of moduleIds) {
    const copy = packageCopy(id);
    if (copy === undefined || !shared.has(copy.name)) continue;
    copies.set(copy.name, (copies.get(copy.name) ?? new Set<string>()).add(copy.dir));
  }
  return new Map([...copies].filter(([, dirs]) => dirs.size > 1).map(([name, dirs]) => [name, [...dirs].sort()]));
}
