import { existsSync } from 'node:fs';
import { join } from 'node:path';

// only the internal tree holds .public-paths.
export function isPublicMirror(root) {
  return !existsSync(join(root, '.public-paths'));
}

// Mirrors read_paths() in tools/publish-monorepo.py; Python's rstrip("/") drops EVERY trailing
// slash, so the naive /\/$/ diverges on `a/b//`.
export function parsePathsManifest(raw) {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
    .map((l) => l.replace(/\/+$/, ''));
}

// Mirrors read_negations() in the same publisher. A negation drops a path an allowlist entry
// would otherwise pull in; filter-repo expresses it as a --filename-callback, not a --path.
export function parseNegations(raw) {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('!'))
    .map((l) => l.slice(1).trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

// The trailing slash is load-bearing: without it `apps/local-lab` swallows `apps/local-lab-mcp`
// and an unclassified package reads as covered.
export function covers(entry, file) {
  return file === entry || file.startsWith(`${entry}/`);
}

export function published(file, allow, deny = []) {
  return allow.some((entry) => covers(entry, file)) && !deny.some((entry) => covers(entry, file));
}
