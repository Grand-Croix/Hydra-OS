// Proves that nomad/hub.hcl builds one router on the admin host for each moved admin domain, on the boss service only,
// and that the map keys are the domains of the manifest path aliases below the admin root. Reads the job spec as text.
import pluginsConfig from '@hydrahost/plugins-config';
import { PATH_ALIAS_SOURCE_ROOT } from 'src/plugin-host/path-alias-table';
import { describe, expect, it } from 'vitest';
import { hasTemplate, readTemplateIfPresent } from './env-template-test-helpers';

const SEGMENT = '[a-z0-9][a-z0-9-]*';
const MATCHER = `PathPrefix\\(\`/api/v1/admin/${SEGMENT}(/${SEGMENT})*/?\`\\)`;
const MAP_ENTRY = new RegExp(`^ {4}[a-z][a-z0-9-]* += "${MATCHER}( \\|\\| ${MATCHER})*"$`);

function movedDomainEntries(spec: string): string[] {
  const lines = spec.split('\n');
  const start = lines.findIndex((line) => line.startsWith('  moved_admin_domains = {'));
  if (lines[start] === '  moved_admin_domains = {}') return [];
  const end = lines.findIndex((line, index) => index > start && line === '  }');
  return lines.slice(start + 1, end);
}

describe.skipIf(!hasTemplate('hub.hcl'))('routers of the moved admin domains', () => {
  const spec = readTemplateIfPresent('hub.hcl');

  it('builds one router on the admin host for each moved domain', () => {
    expect(spec).toContain(
      '"traefik.http.routers.hydraos-admin-moved-${domain}.rule=Host(`${local.admin_hostname}`) && (${matcher})",',
    );
    expect(spec).toContain(
      '"traefik.http.routers.hydraos-admin-moved-${domain}.priority=${local.router_priority + 10}",',
    );
    expect(spec).toContain('"traefik.http.routers.hydraos-admin-moved-${domain}.entrypoints=websecure",');
    expect(spec).toContain('"traefik.http.routers.hydraos-admin-moved-${domain}.tls=true",');
  });

  it('adds the routers to the boss service only', () => {
    expect(spec).toContain('], service.key == "boss" ? local.moved_admin_router_tags : [])');
    expect(spec).toContain('tags = concat([');
    expect(spec.split('local.moved_admin_router_tags')).toHaveLength(2);
  });

  it('puts no middleware on a moved-domain router', () => {
    const start = spec.indexOf('moved_admin_router_tags = flatten([');
    const template = spec.slice(start, spec.indexOf('\n  ])', start));

    expect(start).toBeGreaterThanOrEqual(0);
    expect(template).toContain('hydraos-admin-moved-');
    expect(template).not.toContain('middlewares');
    expect(template).not.toContain('replacepath');
  });

  it('takes only PathPrefix matchers of literal paths below /api/v1/admin/', () => {
    expect(spec.split('moved_admin_domains = ')).toHaveLength(2);
    for (const entry of movedDomainEntries(spec)) expect(entry).toMatch(MAP_ENTRY);
  });

  it('has one map entry for each domain of a manifest path alias below the admin root, and no other entry', () => {
    const declared = new Set(
      pluginsConfig.flatMap(({ plugin }) =>
        (plugin.pathAliases ?? [])
          .filter(({ from }) => from.startsWith(PATH_ALIAS_SOURCE_ROOT))
          .map(({ domain }) => domain),
      ),
    );
    const mapped = movedDomainEntries(spec).map((entry) => entry.trim().split(/\s/, 1)[0]);

    expect(mapped.sort()).toEqual([...declared].sort());
  });

  it.each([
    '    servers      = "PathPrefix(`/api/v1/admin/servers`)"',
    '    zone-secrets = "PathPrefix(`/api/v1/admin/zones`) || PathPrefix(`/api/v1/admin/zone-secrets`)"',
  ])('accepts the line that nomad fmt writes in a map of two domains: %s', (entry) => {
    expect(MAP_ENTRY.test(entry)).toBe(true);
  });

  it.each([
    ['    servers = "PathPrefix(`/api/v1/admin/servers`)"', true],
    ['    servers = "PathPrefix(`/api/v1/admin/servers/`)"', true],
    ['    servers = "PathPrefix(`/api/v1/admin/servers/jobs`) || PathPrefix(`/api/v1/admin/server-notes`)"', true],
    ['    servers = "PathRegexp(`.*|/api/v1/admin/`)"', false],
    ['    servers = "PathRegexp(`^/api/v1/admin/servers/[^/]+/jobs$`)"', false],
    ['    servers = "Path(`/api/v1/admin/servers`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin/`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin`)"', false],
    ['    servers = "PathPrefix(`/x/api/v1/admin/servers`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin/servers/../zones`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin/servers`, `/`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin/servers`) || PathPrefix(`/`)"', false],
    ['    servers = "PathPrefix(`/api/v1/servers`)"', false],
    ['    servers = "PathPrefix(`/api/v1/admin/servers`) && Method(`GET`)"', false],
    ['    servers = "Host(`hub.example.com`) && PathPrefix(`/api/v1/admin/servers`)"', false],
    ['    Servers = "PathPrefix(`/api/v1/admin/servers`)"', false],
    ['    # servers', false],
  ])('reads the map entry %s as valid: %s', (entry, valid) => {
    expect(MAP_ENTRY.test(entry)).toBe(valid);
  });
});
