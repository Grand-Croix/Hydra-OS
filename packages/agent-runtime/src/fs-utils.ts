import { randomUUID } from 'node:crypto';
import { access, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

// Shared filesystem primitives — one implementation so the next improvement
// (e.g. fsync-before-rename) lands in a single place.

export async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error; // surface EACCES, ENOTDIR, … instead of misreporting "absent"
  }
}

export async function readFileIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error; // surface EACCES, ENOTDIR, … instead of misreporting "absent"
  }
}

async function writeTempBeside(path: string, content: string, mode: number): Promise<string> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(path)}.${randomUUID()}.tmp`);
  await writeFile(tmp, content, { mode });
  return tmp;
}

// Temp-file-then-rename so secret files are never observable partially written
// or with a wrong mode (the DEB used `install -m 0600 /dev/null` for the same reason).
export async function writeFileAtomic(path: string, content: string, mode: number): Promise<void> {
  const tmp = await writeTempBeside(path, content, mode);
  try {
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

export type FileWriteMethod = 'atomic' | 'in-place';

// rename(2) onto a bind-mounted file (a container's /etc/hosts) fails with these.
const BIND_MOUNT_RENAME_CODES = new Set(['EBUSY', 'EXDEV']);

// Like writeFileAtomic, but a rename refused by a bind mount rewrites the existing file in
// place (not atomic; keeps its inode and mode). Not for secrets. Other errors propagate.
export async function writeFileAtomicOrInPlace(path: string, content: string, mode: number): Promise<FileWriteMethod> {
  const tmp = await writeTempBeside(path, content, mode);
  try {
    await rename(tmp, path);
    return 'atomic';
  } catch (error) {
    await rm(tmp, { force: true });
    if (!BIND_MOUNT_RENAME_CODES.has((error as NodeJS.ErrnoException).code ?? '')) throw error;
  }
  const bytes = Buffer.from(content, 'utf8');
  // r+ never creates the file; write-then-truncate never leaves it empty mid-rewrite.
  const handle = await open(path, 'r+');
  try {
    await handle.writeFile(bytes);
    await handle.truncate(bytes.length);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return 'in-place';
}
