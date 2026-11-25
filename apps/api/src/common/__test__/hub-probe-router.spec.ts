// Proves that nomad/hub.hcl answers the Traffic Manager probe of brokkr.<env>/healthcheck through a
// router and a service that do not depend on the readiness health check of the hub fronts.
import { describe, expect, it } from 'vitest';
import { HUB_PROBE_USER_AGENT } from '../logging-middleware';
import { hasTemplate, readTemplateIfPresent } from './env-template-test-helpers';

function staticServiceBody(job: string, name: string): string {
  const start = job.indexOf(`    service {\n      name         = "${name}"`);
  if (start === -1) return '';
  return job.slice(start, job.indexOf('\n    }\n', start));
}

function tagValue(body: string, label: string): string | undefined {
  const line = body.split('\n').find((candidate) => candidate.trim().startsWith(`"${label}=`));
  return line?.trim().slice(`"${label}=`.length, -'",'.length);
}

describe.skipIf(!hasTemplate('hub.hcl'))('probe router of the hub spec', () => {
  const job = readTemplateIfPresent('hub.hcl');
  const probe = staticServiceBody(job, 'hydraos-probe');

  it('registers the probe as a Nomad service of the app task on the port of the fronts', () => {
    expect(probe).toContain('port         = "http"');
    expect(probe).toContain('address_mode = "host"');
    expect(probe).toContain('provider     = "nomad"');
    expect(probe).toContain('task         = "app"');
    expect(probe).toContain('"traefik.enable=true"');
    expect(probe).toContain('"datacenter.${NOMAD_DC}"');
  });

  it('routes the exact liveness path of the hub host and nothing else', () => {
    expect(tagValue(probe, 'traefik.http.routers.hydraos-probe.rule')).toBe(
      'Host(`${local.hostname}`) && Path(`/healthcheck`)',
    );
    expect(tagValue(probe, 'traefik.http.routers.hydraos-probe.entrypoints')).toBe('websecure');
    expect(tagValue(probe, 'traefik.http.routers.hydraos-probe.tls')).toBe('true');
  });

  it('gives the probe router a priority above the hub router', () => {
    expect(job).toContain('"traefik.http.routers.${service.key}.priority=${local.router_priority}"');
    const priority = tagValue(probe, 'traefik.http.routers.hydraos-probe.priority') ?? '';
    const offset = /^\$\{local\.router_priority \+ (\d+)\}$/.exec(priority)?.[1];

    expect(Number(offset)).toBeGreaterThan(0);
  });

  it('checks the probe service on liveness and never on readiness', () => {
    expect(tagValue(probe, 'traefik.http.services.hydraos-probe.loadbalancer.healthcheck.path')).toBe('/healthcheck');
    expect(probe).not.toContain('/healthcheck/ready');
  });

  it('sends the user agent that the request log skips on the liveness path', () => {
    expect(tagValue(probe, 'traefik.http.services.hydraos-probe.loadbalancer.healthcheck.headers.User-Agent')).toBe(
      HUB_PROBE_USER_AGENT,
    );
  });

  it('keeps readiness as the health check of each front', () => {
    expect(job).toContain(
      '"traefik.http.services.${service.key}.loadbalancer.healthcheck.path=/healthcheck/ready"',
    );
  });

  it('names no service on a router, so the probe router can reach only the probe service', () => {
    expect(job).not.toMatch(/traefik\.http\.routers\.[^.=]+\.service=/);
  });
});
