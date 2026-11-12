import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sendFile, type SendFileResponse } from '../send-file.js';

interface CapturedResponse extends SendFileResponse {
  headers: Record<string, string>;
  statusCode: number | null;
  chunks: Buffer[];
}

function makeResponse(): CapturedResponse {
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  return {
    headers,
    chunks,
    statusCode: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    on(_event: 'close', _listener: () => void) {
      return this;
    },
    write(chunk: Buffer | string) {
      chunks.push(Buffer.from(chunk));
      return true;
    },
    end(cb?: () => void) {
      if (cb) cb();
      return this;
    },
  };
}

describe('sendFile Cache-Control', () => {
  let root: string;
  let filePath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'send-file-'));
    filePath = join(root, 'artifact.img');
    writeFileSync(filePath, Buffer.from('payload'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('defaults to public, max-age=43200 with an Expires header', async () => {
    const res = makeResponse();
    await sendFile(res, filePath, { mimetype: 'application/octet-stream' });
    expect(res.headers['Cache-Control']).toBe('public, max-age=43200');
    expect(res.headers['Expires']).toBeDefined();
  });

  it('emits no-store, private and no Expires when noStore is set', async () => {
    const res = makeResponse();
    await sendFile(res, filePath, { mimetype: 'application/octet-stream', noStore: true });
    expect(res.headers['Cache-Control']).toBe('no-store, private');
    expect(res.headers['Expires']).toBeUndefined();
  });

  it('noStore overrides an explicit maxAge', async () => {
    const res = makeResponse();
    await sendFile(res, filePath, { mimetype: 'application/octet-stream', maxAge: 99, noStore: true });
    expect(res.headers['Cache-Control']).toBe('no-store, private');
  });
});

describe('sendFile trailer', () => {
  let root: string;
  let filePath: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'send-file-trailer-'));
    filePath = join(root, 'artifact.img');
    writeFileSync(filePath, Buffer.from('payload'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes the trailer after the file and counts it in Content-Length', async () => {
    const res = makeResponse();
    await sendFile(res, filePath, { mimetype: 'application/octet-stream', trailer: Buffer.from('-tail') });
    expect(res.headers['Content-Length']).toBe(String('payload-tail'.length));
    expect(Buffer.concat(res.chunks).toString()).toBe('payload-tail');
  });

  it('sends the file alone without a trailer', async () => {
    const res = makeResponse();
    await sendFile(res, filePath, { mimetype: 'application/octet-stream' });
    expect(res.headers['Content-Length']).toBe(String('payload'.length));
    expect(Buffer.concat(res.chunks).toString()).toBe('payload');
  });
});
