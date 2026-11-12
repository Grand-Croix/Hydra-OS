import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { LocalImageRefRefusedError, loadStackFromImage } from '../oci-load';

function tarWith(name: string, content: string): Buffer {
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(content.length.toString(8).padStart(11, '0'), 124);
  header.write('0', 156);
  const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
  body.write(content);
  return Buffer.concat([header, body, Buffer.alloc(1024)]);
}

describe('loadStackFromImage local refs', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['file:///etc/passwd', 'dir:///etc'])(
    'refuses %s by default so an API caller cannot read the hub filesystem',
    async (ref) => {
      vi.stubEnv('STACK_LOCAL_IMAGE_REFS', '');
      await expect(loadStackFromImage(ref)).rejects.toBeInstanceOf(LocalImageRefRefusedError);
    },
  );

  it('reads a dir:// stack only when local refs are explicitly enabled for development', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stack-image-'));
    writeFileSync(join(dir, 'stack.yaml'), 'kind: Stack\nmetadata:\n  name: demo\n');
    vi.stubEnv('STACK_LOCAL_IMAGE_REFS', 'true');

    const doc = await loadStackFromImage(`dir://${dir}`);

    expect(doc.metadata).toEqual({ name: 'demo', image: `dir://${dir}` });
  });

  it('reads stack.yaml out of a file:// tarball only when local refs are explicitly enabled', async () => {
    const tarball = join(mkdtempSync(join(tmpdir(), 'stack-tar-')), 'image.tar');
    writeFileSync(tarball, tarWith('stack.yaml', 'kind: Stack\nmetadata:\n  name: packed\n'));
    vi.stubEnv('STACK_LOCAL_IMAGE_REFS', 'true');

    const doc = await loadStackFromImage(`file://${tarball}`);

    expect(doc.metadata).toEqual({ name: 'packed', image: `file://${tarball}` });
  });
});

describe('loadStackFromImage registry auth realm', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function registryChallenging(realm: string) {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(null, { status: 401, headers: { 'www-authenticate': `Bearer realm="${realm}",service="reg"` } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it.each([
    'http://auth.example.com/token',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/token',
    'https://[::1]/token',
    'https://localhost/token',
    'https://metadata.google.internal/token',
    'https://[::ffff:169.254.169.254]/token',
    'https://[::ffff:a9fe:a9fe]/token',
    'https://[::ffff:10.0.0.5]/token',
  ])('never sends the token request to an untrusted realm %s', async (realm) => {
    const fetchMock = registryChallenging(realm);

    await expect(loadStackFromImage('oci://registry.example.com/team/stack:1')).rejects.toThrow(/auth realm/);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('https://registry.example.com/v2/');
  });

  it('follows an https realm on a public IPv4-mapped IPv6 address instead of blocking every mapped host', async () => {
    const fetchMock = registryChallenging('https://[::ffff:8.8.8.8]/token');
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 401,
        headers: { 'www-authenticate': 'Bearer realm="https://[::ffff:8.8.8.8]/token"' },
      }),
    );
    fetchMock.mockResolvedValueOnce(new Response('denied', { status: 403, statusText: 'Forbidden' }));

    await expect(loadStackFromImage('oci://registry.example.com/team/stack:1')).rejects.toThrow(
      /auth token from .*: 403/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('follows an https realm on a public host, as Docker Hub and GHCR issue', async () => {
    const fetchMock = registryChallenging('https://auth.example.com/token');
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 401,
        headers: { 'www-authenticate': 'Bearer realm="https://auth.example.com/token"' },
      }),
    );
    fetchMock.mockResolvedValueOnce(new Response('denied', { status: 403, statusText: 'Forbidden' }));

    await expect(loadStackFromImage('oci://registry.example.com/team/stack:1')).rejects.toThrow(
      /auth token from auth.example.com: 403/,
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toMatch(/^https:\/\/auth\.example\.com\/token\?/);
  });
});
