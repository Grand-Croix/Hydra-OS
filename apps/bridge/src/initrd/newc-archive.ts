const NEWC_MAGIC = '070701';
const NEWC_HEADER_LENGTH = 110;
const NEWC_TRAILER_NAME = 'TRAILER!!!';
const S_IFREG = 0o100000;

export interface NewcFile {
  name: string;
  mode: number;
  data: Buffer;
  uid?: number;
  gid?: number;
  mtime?: number;
}

function hex8(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`newc header field out of range: ${value}`);
  }
  return value.toString(16).toUpperCase().padStart(8, '0');
}

function padTo4(length: number): Buffer {
  return Buffer.alloc((4 - (length % 4)) % 4);
}

function newcEntry(
  ino: number,
  mode: number,
  uid: number,
  gid: number,
  mtime: number,
  name: string,
  data: Buffer,
): Buffer {
  const nameBytes = Buffer.from(`${name}\0`, 'utf-8');
  const header = Buffer.from(
    NEWC_MAGIC + [ino, mode, uid, gid, 1, mtime, data.length, 0, 0, 0, 0, nameBytes.length, 0].map(hex8).join(''),
    'ascii',
  );
  return Buffer.concat([header, nameBytes, padTo4(NEWC_HEADER_LENGTH + nameBytes.length), data, padTo4(data.length)]);
}

// Regular files only: the kernel unpacker does not create parent directories, so they must already exist.
export function buildNewcArchive(files: readonly NewcFile[]): Buffer {
  const entries = files.map((file, index) => {
    if (file.name === '' || file.name.startsWith('/') || file.name.split('/').includes('..')) {
      throw new RangeError(`invalid newc entry name: ${JSON.stringify(file.name)}`);
    }
    return newcEntry(
      index + 1,
      S_IFREG | (file.mode & 0o7777),
      file.uid ?? 0,
      file.gid ?? 0,
      file.mtime ?? 0,
      file.name,
      file.data,
    );
  });
  return Buffer.concat([...entries, newcEntry(0, 0, 0, 0, 0, NEWC_TRAILER_NAME, Buffer.alloc(0))]);
}

// The kernel only accepts a concatenated (compressed or not) initramfs member that starts on a 4-byte boundary.
export function appendableNewcArchive(precedingBytes: number, files: readonly NewcFile[]): Buffer {
  return Buffer.concat([padTo4(precedingBytes), buildNewcArchive(files)]);
}
