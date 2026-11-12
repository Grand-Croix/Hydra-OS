import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as yaml from 'js-yaml';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { getErrorMessage } from '@repo/utils';
import { userScenarioLibraryDir } from '../../common/lab-state';
import { ensureSecretDir, writeSecretFile } from '../../common/secret-file';
import {
  BUNDLE_FILES,
  type BundleIndex,
  BundleIndexSchema,
  ScenarioIdSchema,
  type ScenarioLibraryEntry,
  type ScenarioManifest,
} from '../../contract';
import {
  bundleDigest,
  BundleError,
  contentDigest,
  isBundleDir,
  loadBundleYaml,
  type LoadedBundle,
  packBundle,
  readBundle,
  unpackBundle,
} from '../bundle/bundle-codec';
import { BUNDLE_VALIDATE_CONTEXT, validateBundle, type ValidateContextSource } from '../bundle/bundle-validate';
import { withFileLock } from './index-lock';

export interface LibraryRoots {
  builtin: string;
  vendor: string[];
  user: string;
}
export const SCENARIO_LIBRARY_ROOTS = Symbol('SCENARIO_LIBRARY_ROOTS');

export function defaultLibraryRoots(): LibraryRoots {
  const repo = join(__dirname, '..', '..', '..', '..', '..');
  const plugins = join(repo, 'packages', 'plugins');
  const vendor = existsSync(plugins)
    ? readdirSync(plugins)
        .map((name) => join(plugins, name, 'scenarios'))
        .filter((dir) => existsSync(dir))
    : [];
  return { builtin: join(__dirname, '..', '..', '..', 'scenarios'), vendor, user: userScenarioLibraryDir() };
}

export interface LibraryRoot {
  id: string;
  kind: 'builtin' | 'vendor' | 'user';
  path: string;
  label: string;
}

export interface LibraryEntry {
  id: string;
  version: string;
  digest: string;
  rootId: string;
  dir: string;
}

export type BundleRef = { id: string; version?: string } | { digest: string };
export interface LibraryItem {
  entry: ScenarioLibraryEntry;
  bundle: LoadedBundle;
  rootId: string;
}

/** A vendor or user bundle the library could not read; `ref` is the folder name or `id@version`. */
export interface LibraryProblem {
  rootId: string;
  ref: string;
  message: string;
}

export interface CollisionSide {
  contentDigest: string;
  author: string;
  authoredOn: ScenarioManifest['authoredOn'];
}

export interface LibraryCollision {
  id: string;
  version: string;
  existing: CollisionSide;
  incoming: CollisionSide;
}

const collisionMessage = ({ id, version, existing, incoming }: LibraryCollision): string =>
  `${id}@${version} already exists with other content (have ${existing.contentDigest.slice(0, 12)} by ${existing.author}, ` +
  `got ${incoming.contentDigest.slice(0, 12)} by ${incoming.author}) — import it as a fork`;

export class ScenarioCollision extends ConflictException {
  constructor(readonly collision: LibraryCollision) {
    super(collisionMessage(collision));
  }
}

const sideOf = (bundle: LoadedBundle): CollisionSide => ({
  contentDigest: contentDigest(bundle.index),
  author: bundle.manifest.author,
  authoredOn: bundle.manifest.authoredOn,
});

const toLibraryEntry = (item: LibraryItem): LibraryEntry => ({
  id: item.entry.id,
  version: item.entry.version,
  digest: item.entry.digest,
  rootId: item.rootId,
  dir: item.bundle.dir,
});

export function libraryEntryOf(
  bundle: LoadedBundle,
  root: ScenarioLibraryEntry['root'],
  digest: string,
): ScenarioLibraryEntry {
  const { manifest, params } = bundle;
  return {
    id: manifest.id,
    version: manifest.version,
    digest,
    contentDigest: contentDigest(bundle.index),
    title: manifest.title,
    description: manifest.description,
    author: manifest.author,
    root,
    baseline: manifest.baseline,
    requires: manifest.requires,
    params,
    disabledReason: manifest.disabledReason ?? null,
    lastResult: null,
  };
}

// the id part is cut, not the author suffix, and a cut never leaves an outer dash
function forkIdFor(id: string, author: string): string {
  const head = id.slice(0, Math.max(1, 62 - author.length)).replace(/-+$/, '');
  return `${head}-${author}`.slice(0, 63).replace(/-+$/, '');
}

@Injectable()
export class ScenarioLibraryService {
  private readonly log = new Logger(ScenarioLibraryService.name);
  private readonly paths: LibraryRoots;
  private folderCache: { items: LibraryItem[]; problems: LibraryProblem[] } | null = null;
  private userCache: { key: string; items: LibraryItem[]; problems: LibraryProblem[] } | null = null;

  constructor(
    @Optional() @Inject(SCENARIO_LIBRARY_ROOTS) paths: LibraryRoots | undefined,
    @Inject(BUNDLE_VALIDATE_CONTEXT) private readonly validate: ValidateContextSource,
  ) {
    this.paths = paths ?? defaultLibraryRoots();
  }

  roots(): LibraryRoot[] {
    return [
      { id: 'builtin', kind: 'builtin', path: this.paths.builtin, label: 'Built-in' },
      ...this.paths.vendor.map((path): LibraryRoot => {
        const plugin = basename(dirname(path));
        return { id: `vendor:${plugin}`, kind: 'vendor', path, label: `${plugin} plugin` };
      }),
      { id: 'user', kind: 'user', path: this.paths.user, label: 'My library' },
    ];
  }

  private folderItems(root: LibraryRoot, kind: 'builtin' | 'vendor', problems: LibraryProblem[]): LibraryItem[] {
    if (!existsSync(root.path)) return [];
    return readdirSync(root.path)
      .filter((name) => !name.startsWith('.') && isBundleDir(join(root.path, name)))
      .flatMap((name) => {
        const dir = join(root.path, name);
        try {
          const bundle = readBundle(dir, { trusted: true });
          return [{ entry: libraryEntryOf(bundle, kind, contentDigest(bundle.index)), bundle, rootId: root.id }];
        } catch (error) {
          // a built-in is checkout code its own spec pins, so a broken one fails the listing instead of vanishing
          if (kind === 'builtin')
            throw new Error(`the built-in bundle ${dir} cannot be read: ${getErrorMessage(error)}`, { cause: error });
          this.log.warn(`skipping unreadable bundle ${dir}: ${getErrorMessage(error)}`);
          problems.push({ rootId: root.id, ref: name, message: getErrorMessage(error) });
          return [];
        }
      });
  }

  private indexFile(): string {
    return join(this.paths.user, 'index.json');
  }

  private readUserIndex(): BundleIndex {
    const file = this.indexFile();
    if (!existsSync(file)) return {};
    try {
      return BundleIndexSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch (error) {
      throw new ServiceUnavailableException(
        `the scenario library index ${file} cannot be read (${getErrorMessage(error)}); repair it before the library writes to it`,
      );
    }
  }

  private writeUserIndex(index: BundleIndex): void {
    writeSecretFile(this.indexFile(), `${JSON.stringify(index, null, 2)}\n`);
  }

  private userItems(problems: LibraryProblem[]): LibraryItem[] {
    let index: BundleIndex;
    try {
      index = this.readUserIndex();
    } catch (error) {
      this.log.warn(`listing the user library as empty: ${getErrorMessage(error)}`);
      problems.push({ rootId: 'user', ref: 'index.json', message: getErrorMessage(error) });
      return [];
    }
    return Object.entries(index).flatMap(([id, versions]) =>
      Object.entries(versions).flatMap(([version, digest]) => {
        try {
          const bundle = readBundle(join(this.paths.user, digest));
          return [{ entry: libraryEntryOf(bundle, 'user', digest), bundle, rootId: 'user' }];
        } catch (error) {
          this.log.warn(`skipping unreadable library entry ${digest}: ${getErrorMessage(error)}`);
          problems.push({ rootId: 'user', ref: `${id}@${version}`, message: getErrorMessage(error) });
          return [];
        }
      }),
    );
  }

  private readFolderRoots(): { items: LibraryItem[]; problems: LibraryProblem[] } {
    const problems: LibraryProblem[] = [];
    const items = this.roots().flatMap((r) => (r.kind === 'user' ? [] : this.folderItems(r, r.kind, problems)));
    return { items, problems };
  }

  // another lab process writes the user index too, so the user root is re-read whenever the file changes
  private indexKey(): string {
    const st = statSync(this.indexFile(), { throwIfNoEntry: false });
    return st === undefined ? 'absent' : `${st.mtimeMs}:${st.size}`;
  }

  private readRoots(): { items: LibraryItem[]; problems: LibraryProblem[] } {
    this.folderCache ??= this.readFolderRoots();
    const key = this.indexKey();
    if (this.userCache?.key !== key) {
      const problems: LibraryProblem[] = [];
      this.userCache = { key, items: this.userItems(problems), problems };
    }
    return {
      items: [...this.folderCache.items, ...this.userCache.items],
      problems: [...this.folderCache.problems, ...this.userCache.problems],
    };
  }

  items(): LibraryItem[] {
    return this.readRoots().items;
  }

  /** The vendor and user bundles the cached read skipped, with the reason. */
  problems(): LibraryProblem[] {
    return this.readRoots().problems;
  }

  /** Re-reads every root; a writer outside this service calls it after it changes a built-in or vendor root. */
  async reload(): Promise<void> {
    this.folderCache = null;
    this.userCache = null;
  }

  list(): ScenarioLibraryEntry[] {
    return this.items().map((item) => item.entry);
  }

  get(ref: BundleRef): LibraryItem {
    const matches = this.items().filter((item) =>
      'digest' in ref
        ? item.entry.digest === ref.digest
        : item.entry.id === ref.id && (ref.version === undefined || item.entry.version === ref.version),
    );
    const newest = matches.sort((a, b) =>
      b.entry.version.localeCompare(a.entry.version, undefined, { numeric: true }),
    )[0];
    if (!newest) throw new NotFoundException(`no scenario bundle matches ${JSON.stringify(ref)}`);
    return newest;
  }

  find(id: string, version: string): LibraryEntry | null {
    const item = this.items().find((i) => i.entry.id === id && i.entry.version === version);
    return item ? toLibraryEntry(item) : null;
  }

  byDigest(digest: string): LibraryEntry | null {
    const item = this.items().find((i) => i.entry.digest === digest);
    return item ? toLibraryEntry(item) : null;
  }

  /** Runs under the index lock. */
  private store(tgz: string, bundle: LoadedBundle): LibraryItem {
    // read first: a corrupt index refuses the write before any file of it lands in the library
    const index = this.readUserIndex();
    const digest = bundleDigest(tgz);
    const dir = join(this.paths.user, digest);
    const { id, version } = bundle.manifest;
    copyFileSync(tgz, join(this.paths.user, `${digest}.tgz`));
    rmSync(dir, { recursive: true, force: true });
    cpSync(bundle.dir, dir, { recursive: true });
    this.writeUserIndex({ ...index, [id]: { ...index[id], [version]: digest } });
    this.userCache = null;
    const stored = readBundle(dir);
    return { entry: libraryEntryOf(stored, 'user', digest), bundle: stored, rootId: 'user' };
  }

  /** Runs under the index lock, so two labs importing one id and version store one entry and refuse the other. */
  private async admit(
    bundle: LoadedBundle,
    tgz: string,
    work: string,
    opts: { fork?: boolean },
  ): Promise<{ created: boolean; item: LibraryItem }> {
    // the mtime and size key can miss a same-size rewrite within one tick, so the decision reads the index anew
    this.userCache = null;
    const items = this.items();
    const { id, version, author } = bundle.manifest;
    const existing = items.find((i) => i.entry.id === id && i.entry.version === version);
    if (existing && existing.entry.contentDigest === contentDigest(bundle.index))
      return { created: false, item: existing };
    if (!existing) return { created: true, item: this.store(tgz, bundle) };
    if (!opts.fork)
      throw new ScenarioCollision({ id, version, existing: sideOf(existing.bundle), incoming: sideOf(bundle) });
    const forkId = forkIdFor(id, author);
    if (items.some((i) => i.entry.id === forkId && i.entry.version === version))
      throw new ConflictException(`the fork id ${forkId}@${version} is taken too`);
    const file = await this.rewriteManifest(bundle.dir, { id: forkId }, join(work, 'fork.tgz'));
    return { created: true, item: this.store(file, readBundle(bundle.dir)) };
  }

  private async rewriteManifest(dir: string, patch: Record<string, string>, outFile: string): Promise<string> {
    const file = join(dir, BUNDLE_FILES.manifest);
    const raw = loadBundleYaml(readFileSync(file, 'utf8'));
    if (typeof raw !== 'object' || raw === null) throw new BundleError('scenario.yaml is not a mapping');
    writeFileSync(file, yaml.dump({ ...raw, ...patch }));
    return (await packBundle(dir, outFile)).tgz;
  }

  async importFile(
    tgz: string,
    opts: { fork?: boolean } = {},
  ): Promise<{ created: boolean; item: LibraryItem; warnings: string[] }> {
    const work = mkdtempSync(join(tmpdir(), 'scenario-import-'));
    try {
      const src = join(work, 'bundle');
      mkdirSync(src);
      await unpackBundle(tgz, src);
      const bundle = readBundle(src);
      const report = validateBundle(bundle, this.validate.get());
      if (report.errors.length > 0) throw new BundleError(report.errors.join('; '));
      ensureSecretDir(this.paths.user);
      const admitted = await withFileLock(join(this.paths.user, 'index.lock'), () =>
        this.admit(bundle, tgz, work, opts),
      );
      return { ...admitted, warnings: report.warnings };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }

  async importBundle(tgz: string, opts: { fork?: boolean } = {}): Promise<LibraryEntry> {
    return toLibraryEntry((await this.importFile(tgz, opts)).item);
  }

  async exportFile(ref: BundleRef): Promise<{ fileName: string; digest: string; bytes: Buffer }> {
    const item = this.get(ref);
    const fileName = `${item.entry.id}-${item.entry.version}.tgz`;
    if (item.entry.root === 'user') {
      const stored = join(this.paths.user, `${item.entry.digest}.tgz`);
      return { fileName, digest: item.entry.digest, bytes: readFileSync(stored) };
    }
    const out = mkdtempSync(join(tmpdir(), 'scenario-export-'));
    const src = join(out, 'src');
    try {
      cpSync(item.bundle.dir, src, { recursive: true });
      const packed = await packBundle(src, join(out, fileName));
      return { fileName, digest: packed.digest, bytes: readFileSync(packed.tgz) };
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }

  async duplicate(ref: BundleRef, newId: string): Promise<{ entry: ScenarioLibraryEntry }> {
    const id = ScenarioIdSchema.parse(newId);
    const source = this.get(ref);
    if (this.items().some((i) => i.entry.id === id)) throw new ConflictException(`a bundle '${id}' exists already`);
    const work = mkdtempSync(join(tmpdir(), 'scenario-dup-'));
    try {
      const src = join(work, 'bundle');
      cpSync(source.bundle.dir, src, { recursive: true });
      const file = await this.rewriteManifest(src, { id, version: '1.0.0' }, join(work, 'bundle.tgz'));
      const result = await this.importFile(file);
      return { entry: result.item.entry };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
}
