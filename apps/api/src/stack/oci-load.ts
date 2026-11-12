// Reads `stack.yaml` from an oci:// or registry ref; dir:// and file:// read the hub's
// own filesystem, so they are refused unless STACK_LOCAL_IMAGE_REFS=true (local dev only).

import { isPublicHttpsUrl } from '@repo/api-client';
import { isRecord } from '@repo/utils';
import { readFile } from 'fs/promises';
import { load as parseYaml } from 'js-yaml';
import { homedir } from 'os';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { z } from 'zod';

/** True if `ref` looks like a stack image location (vs. inline YAML/JSON). */
export function isStackImageRef(ref: string): boolean {
  return /^(oci|dir|file):\/\//.test(ref.trim());
}

/** Stamps `metadata.image` with the ref so `path:` steps resolve back to this image. */
export async function loadStackFromImage(ref: string): Promise<Record<string, unknown>> {
  const r = ref.trim();
  const doc = parseYaml(await readStackYaml(r));
  if (!isRecord(doc)) throw new Error('stack.yaml did not parse to an object');
  const metadata = isRecord(doc.metadata) ? doc.metadata : {};
  return { ...doc, metadata: { ...metadata, image: r } };
}

export class LocalImageRefRefusedError extends Error {
  constructor() {
    super('dir:// and file:// stack image refs are disabled on this hub');
    this.name = 'LocalImageRefRefusedError';
  }
}

function isLocalImageRef(ref: string): boolean {
  return ref.startsWith('dir://') || ref.startsWith('file://');
}

async function readStackYaml(ref: string): Promise<string> {
  if (isLocalImageRef(ref) && process.env.STACK_LOCAL_IMAGE_REFS !== 'true') throw new LocalImageRefRefusedError();
  if (ref.startsWith('dir://')) {
    return readFile(join(ref.slice('dir://'.length), 'stack.yaml'), 'utf8');
  }
  if (ref.startsWith('file://')) {
    const tar = gunzipIfNeeded(await readFile(ref.slice('file://'.length)));
    const content = fileFromTar(tar, 'stack.yaml');
    if (content === undefined) throw new Error('image tarball does not contain stack.yaml at its root');
    return content.toString('utf8');
  }
  return readStackYamlFromRegistry(ref.replace(/^oci:\/\//, ''));
}

// ── native OCI registry v2 client ───────────────────────────────────────────

const MANIFEST_ACCEPT = [
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
].join(', ');

const OciManifestSchema = z.object({
  layers: z.array(z.object({ digest: z.string(), mediaType: z.string().optional() })).optional(),
  manifests: z
    .array(
      z.object({
        digest: z.string(),
        platform: z.object({ os: z.string().optional(), architecture: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

type OciManifest = z.infer<typeof OciManifestSchema>;

const RegistryTokenSchema = z.object({
  token: z.string().optional(),
  access_token: z.string().optional(),
});

const DockerConfigSchema = z.object({
  auths: z
    .record(
      z.object({
        auth: z.string().optional(),
        username: z.string().optional(),
        password: z.string().optional(),
      }),
    )
    .optional(),
});

/** Pull `ref` and return its root `stack.yaml` text via the registry v2 HTTP API. */
async function readStackYamlFromRegistry(ref: string): Promise<string> {
  const { registry, repo, reference } = parseRef(ref);
  const base = `${isLocalRegistry(registry) ? 'http' : 'https'}://${registry}`;
  const auth = await authorize(base, registry, repo);

  let manifest = await fetchManifest(base, repo, reference, auth);
  if (manifest.manifests?.length) {
    const child = pickPlatformManifest(manifest);
    if (!child) throw new Error(`image index for "${ref}" has no usable manifest`);
    manifest = await fetchManifest(base, repo, child.digest, auth);
  }
  const layers = manifest.layers ?? [];
  if (!layers.length) throw new Error(`image "${ref}" has no layers`);

  // stack.yaml lives at the image root; later layers win (overlay semantics).
  let found: Buffer | undefined;
  for (const layer of layers) {
    const tar = gunzipIfNeeded(await fetchBlob(base, repo, layer.digest, auth));
    const content = fileFromTar(tar, 'stack.yaml');
    if (content !== undefined) found = content;
  }
  if (found === undefined) throw new Error('image does not contain stack.yaml at its root');
  return found.toString('utf8');
}

interface ParsedRef {
  registry: string;
  repo: string;
  reference: string;
}

/** Split `registry/repo:tag` or `registry/repo@digest` into its parts. */
function parseRef(ref: string): ParsedRef {
  let rest = ref;
  let registry = 'registry-1.docker.io';
  const slash = rest.indexOf('/');
  if (slash !== -1) {
    const head = rest.slice(0, slash);
    // A leading segment with a dot/port (or `localhost`) is the registry host.
    if (head.includes('.') || head.includes(':') || head === 'localhost') {
      registry = head;
      rest = rest.slice(slash + 1);
    }
  }
  let reference = 'latest';
  const at = rest.indexOf('@');
  if (at !== -1) {
    reference = rest.slice(at + 1); // digest
    rest = rest.slice(0, at);
  } else {
    const colon = rest.lastIndexOf(':');
    if (colon > rest.lastIndexOf('/')) {
      reference = rest.slice(colon + 1); // tag
      rest = rest.slice(0, colon);
    }
  }
  if (!rest) throw new Error(`invalid OCI ref "${ref}": no repository`);
  return { registry, repo: rest, reference };
}

/** Local registries serve plain HTTP. */
function isLocalRegistry(registry: string): boolean {
  const host = registry.split(':')[0].toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === 'host.docker.internal' ||
    host.endsWith('.localhost')
  );
}

/** Resolve an Authorization header for the repo: bearer-token dance or basic. */
async function authorize(base: string, registry: string, repo: string): Promise<string | undefined> {
  const probe = await fetch(`${base}/v2/`);
  if (probe.status !== 401) return undefined; // open registry (or error surfaced later)
  const challenge = probe.headers.get('www-authenticate') ?? '';
  const basic = await dockerBasicAuth(registry);
  if (/^bearer/i.test(challenge)) {
    const realm = challengeParam(challenge, 'realm');
    if (!realm) throw new Error(`registry ${registry}: malformed bearer challenge`);
    const url = new URL(realm);
    assertTrustedRealm(url, registry);
    const service = challengeParam(challenge, 'service');
    if (service) url.searchParams.set('service', service);
    url.searchParams.set('scope', `repository:${repo}:pull`);
    const res = await fetch(url, { headers: basic ? { Authorization: `Basic ${basic}` } : {} });
    if (!res.ok) throw new Error(`auth token from ${url.host}: ${res.status} ${res.statusText}`);
    const body = RegistryTokenSchema.parse(await res.json());
    const token = body.token ?? body.access_token;
    if (!token) throw new Error(`auth token from ${url.host}: empty response`);
    return `Bearer ${token}`;
  }
  if (/^basic/i.test(challenge)) {
    if (!basic) throw new Error(`registry ${registry} requires credentials; none found in docker config`);
    return `Basic ${basic}`;
  }
  return undefined;
}

// The realm comes from the registry's own response, so a hostile registry could aim the hub's
// token request at plain-http or internal endpoints (cloud metadata, cluster services).
function assertTrustedRealm(realm: URL, registry: string): void {
  if (isLocalRegistry(registry)) return;
  if (!isPublicHttpsUrl(realm.href) || realm.hostname.toLowerCase().endsWith('.internal')) {
    throw new Error(`registry ${registry}: refusing untrusted auth realm ${realm.host}`);
  }
}

function challengeParam(challenge: string, key: string): string | undefined {
  return challenge.match(new RegExp(`${key}="([^"]*)"`, 'i'))?.[1];
}

// Inline docker-config credentials only; credential helpers would need a subprocess.
async function dockerBasicAuth(registry: string): Promise<string | undefined> {
  try {
    const cfg = DockerConfigSchema.parse(JSON.parse(await readFile(join(homedir(), '.docker', 'config.json'), 'utf8')));
    const auths = cfg.auths ?? {};
    const keys = [registry, `https://${registry}`, `http://${registry}`];
    if (registry === 'registry-1.docker.io' || registry === 'index.docker.io') {
      keys.push('https://index.docker.io/v1/', 'docker.io');
    }
    for (const k of keys) {
      const e = auths[k];
      if (!e) continue;
      if (e.auth) return e.auth;
      if (e.username && e.password) return Buffer.from(`${e.username}:${e.password}`).toString('base64');
    }
  } catch {
    // No readable docker config: pull anonymously.
  }
  return undefined;
}

async function fetchManifest(base: string, repo: string, ref: string, auth?: string): Promise<OciManifest> {
  const res = await fetch(`${base}/v2/${repo}/manifests/${ref}`, {
    headers: withAuth({ Accept: MANIFEST_ACCEPT }, auth),
  });
  if (!res.ok) throw new Error(`manifest "${ref}": ${res.status} ${res.statusText}`);
  return OciManifestSchema.parse(await res.json());
}

async function fetchBlob(base: string, repo: string, digest: string, auth?: string): Promise<Buffer> {
  // Blob GETs commonly 307 to a CDN; fetch follows redirects and (per spec) drops
  // Authorization on the cross-origin hop, which is exactly what the CDN expects.
  const res = await fetch(`${base}/v2/${repo}/blobs/${digest}`, { headers: withAuth({}, auth) });
  if (!res.ok) throw new Error(`blob ${digest.slice(0, 19)}…: ${res.status} ${res.statusText}`);
  return Buffer.from(await res.arrayBuffer());
}

function withAuth(headers: Record<string, string>, auth?: string): Record<string, string> {
  return auth ? { ...headers, Authorization: auth } : headers;
}

function pickPlatformManifest(index: OciManifest): NonNullable<OciManifest['manifests']>[number] | undefined {
  const list = index.manifests ?? [];
  return (
    list.find((m) => m.platform?.os === 'linux' && m.platform?.architecture === 'amd64') ??
    list.find((m) => m.platform?.os === 'linux') ??
    list[0]
  );
}

// ── tar + gzip (in-process) ─────────────────────────────────────────────────

function gunzipIfNeeded(buf: Buffer): Buffer {
  return buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
}

// Handles ustar name+prefix and GNU long names; non-regular entries are skipped.
function fileFromTar(tar: Buffer, name: string): Buffer | undefined {
  let off = 0;
  let longName: string | undefined;
  while (off + 512 <= tar.length) {
    const header = tar.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break; // end-of-archive zero block
    const ustarName = cstr(header, 0, 100);
    const prefix = cstr(header, 345, 155);
    const size = parseInt(cstr(header, 124, 12).trim() || '0', 8) || 0;
    const type = String.fromCharCode(header[156] || 0x30);
    const entryName = longName ?? (prefix ? `${prefix}/${ustarName}` : ustarName);
    longName = undefined;
    const dataStart = off + 512;
    if (type === 'L') {
      // GNU long name: this block's data is the next entry's full name.
      longName = cstr(tar.subarray(dataStart, dataStart + size), 0, size);
    } else if ((type === '0' || type === '\0') && normalizeTarName(entryName) === name) {
      return tar.subarray(dataStart, dataStart + size);
    }
    off = dataStart + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

function normalizeTarName(n: string): string {
  return n.replace(/^\.?\/+/, ''); // strip a leading ./ or /
}

function cstr(buf: Buffer, start: number, len: number): string {
  const slice = buf.subarray(start, start + len);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul === -1 ? slice.length : nul).toString('utf8');
}
