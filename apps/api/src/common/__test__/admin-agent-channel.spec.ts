// Reads nomad/ and terraform/ as text, and renders the zone env templates and the hub job offline.
// The nomad, terraform and go tests skip when the binary is not on the PATH.
import { envTemplateKeys } from '@repo/utils';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupBody, hasTemplate, nomadDir, readTemplate, readTemplateIfPresent } from './env-template-test-helpers';

const AGENT_KEYS = [
  'BRIDGE_AGENT_CHANNEL_LISTEN_ADDR',
  'BRIDGE_AGENT_CHANNEL_ENDPOINT',
  'BRIDGE_AGENT_INSTALL_BASE_URL',
];
const AT_REST_KEY = 'ZONE_SECRETS_AT_REST_KEY';
const REDIS_KEY = 'ZONE_REDIS_CREDENTIAL_KEY';
const SETUP_FLAG = 'ZONE_BRIDGE_SETUP_ENABLED';
const ZONE_KEYS = [SETUP_FLAG, AT_REST_KEY, REDIS_KEY];
const GUARD = '{{- if eq (env "NOMAD_META_zctrl_agent_channel_enabled") "true" }}';
const SERVICE = 'boss-zctrl-agent';
const terraformDir = resolve(nomadDir, '../terraform');
const terraformFile = (name: string) => readFileSync(resolve(terraformDir, name), 'utf8');
const hasNomad = spawnSync('nomad', ['version'], { stdio: 'ignore' }).status === 0;
const hasTerraform = spawnSync('terraform', ['version'], { stdio: 'ignore' }).status === 0;
const hasFiles =
  hasTemplate('hub.hcl') &&
  hasTemplate('admin.env.tpl') &&
  hasTemplate('zone-setup.env.tpl') &&
  hasTemplate('zone-redis.env.tpl') &&
  existsSync(resolve(terraformDir, 'zone-secrets.tf'));

const adminGroup = () => groupBody(readTemplate('hub.hcl'), 'admin');
const tagLines = (body: string) =>
  body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('"traefik.') || line.startsWith('"datacenter.'));

function agentServiceBody(): string {
  const body = adminGroup();
  const start = body.indexOf('    dynamic "service" {');
  return body.slice(start, body.indexOf('\n    }\n', start));
}

/** The entries of a one-line `name = { a = true, b = false }` map of nomad/hub.hcl. */
function boolMap(name: string): Record<string, boolean> {
  const match = new RegExp(`${name}\\s*=\\s*\\{([^}]*)\\}`).exec(readTemplate('hub.hcl'));
  const entries = (match?.[1] ?? '').split(',').map((entry) => entry.trim().split(/\s*=\s*/));
  return Object.fromEntries(entries.filter(([key]) => key).map(([key, value]) => [key, value === 'true']));
}

const nomadvarsEnvs = hasTemplate('nomadvars')
  ? readdirSync(resolve(nomadDir, 'nomadvars'))
      .filter((name) => name.endsWith('.nomadvars'))
      .map((name) => name.replace('.nomadvars', ''))
  : [];
const adminCount = (env: string) =>
  Number(/\n {2}admin = \{\n\s+count\s+= (\d+)/.exec(readTemplate(`nomadvars/${env}.nomadvars`))?.[1]);

describe.skipIf(!hasFiles)('router of the agent channel on its own host', () => {
  const service = agentServiceBody();

  it('registers a second admin service on the agent port, only when the switch is on', () => {
    expect(service).toContain(`for_each = local.agent_channel_enabled ? ["${SERVICE}"] : []`);
    expect(service).toContain('port         = "agent"');
    expect(service).toContain('address_mode = "host"');
    expect(service).toContain('provider     = "nomad"');
    expect(service).toContain('task         = "admin"');
  });

  it('routes the host of the channel and nothing else, over websecure, to the h2c service', () => {
    const tags = tagLines(service);

    expect(tags).toContain('"traefik.http.routers.${service.value}.rule=Host(`${local.zctrl_agent_hostname}`)",');
    expect(tags).toContain('"traefik.http.routers.${service.value}.entrypoints=websecure",');
    expect(tags).toContain('"traefik.http.routers.${service.value}.tls=true",');
    expect(tags).toContain('"traefik.http.routers.${service.value}.service=${service.value}",');
    expect(tags).toContain('"traefik.http.services.${service.value}.loadbalancer.server.scheme=h2c",');
    expect(tags).toContain('"datacenter.${NOMAD_DC}",');
    expect(service).not.toContain('PathPrefix');
    expect(service).not.toContain('admin_hostname');
    expect(readTemplate('hub.hcl')).toMatch(/zctrl_agent_hostname\s+= "zctrl-agent\.\$\{var\.hh_env\}\./);
  });

  it('asks for its own pki/hydra certificate for that host', () => {
    const tags = tagLines(service);

    expect(tags).toContain('"traefik.tls.cert=auto",');
    expect(tags).toContain('"traefik.tls.cert.hostname=${local.zctrl_agent_hostname}",');
  });

  it('has no Traefik HTTP health check, which a gRPC listener would fail', () => {
    expect(service).not.toContain('healthcheck.path');
  });

  it('has no middleware and no source allowlist on the router', () => {
    const tags = tagLines(service);

    expect(tags.filter((tag) => /middlewares|ipallowlist|sourcerange/.test(tag))).toEqual([]);
    expect(service).not.toContain('concat(');
    expect(service).not.toContain('source_ranges');
    expect(readTemplate('hub.hcl')).not.toMatch(/source_ranges|ipallowlist|agent_channel_unfenced|@nomad/);
  });

  it('leaves the boss-admin service and router as they were, with no allowlist on them', () => {
    const body = adminGroup();
    const start = body.indexOf('    service {\n      name         = "boss-admin"');
    const admin = body.slice(start, body.indexOf('\n    }\n', start));

    expect(admin).toContain('"traefik.http.routers.boss-admin.rule=Host(`${local.admin_hostname}`)",');
    expect(admin).toContain('"traefik.http.routers.boss-admin.entrypoints=websecure",');
    expect(admin).toContain('"traefik.http.services.boss-admin.loadbalancer.healthcheck.path=/healthcheck",');
    expect(admin).toContain('"traefik.tls.cert=auto",');
    expect(admin).toContain('port         = "http"');
    for (const word of ['h2c', 'priority', 'ipallowlist', 'middlewares']) expect(admin).not.toContain(word);
  });

  it('checks the gRPC listener with a tcp check that never restarts the allocation', () => {
    const check = service.slice(service.indexOf('check {'));

    expect(check).toMatch(/type\s+= "tcp"/);
    expect(check).toMatch(/port\s+= "agent"/);
    expect(check).not.toContain('check_restart');
  });

  it('adds the agent port and the docker port mapping only when the switch is on', () => {
    const body = adminGroup();

    expect(body).toContain('for_each = local.agent_channel_enabled ? [local.agent_channel_port] : []');
    expect(body).toContain('labels   = ["agent"]');
    expect(body).toContain('ports      = local.agent_channel_enabled ? ["http", "agent"] : ["http"]');
  });

  it('has no dynamic template in the admin group: no CA file is written for the installer', () => {
    expect(adminGroup()).not.toContain('dynamic "template"');
  });

  it('puts the switch, the port, the channel host and the at-rest key path in the job meta', () => {
    const job = readTemplate('hub.hcl');

    expect(job).toContain('zctrl_agent_channel_enabled = local.agent_channel_enabled');
    expect(job).toContain('zctrl_agent_channel_port    = local.agent_channel_port');
    expect(job).toContain('zctrl_agent_base_url        = local.zctrl_agent_hostname');
    expect(job).toContain('zone_secrets_path           = "etc/data/boss/zone-secrets"');
    expect(job).toContain('agent_channel_enabled = lookup(local.agent_channel_by_env, var.hh_env, false)');
  });
});

describe.skipIf(!hasFiles)('nomad/admin.env.tpl agent channel block', () => {
  const template = readTemplate('admin.env.tpl');
  const start = template.indexOf(GUARD);
  const guarded = template.slice(start, template.indexOf('{{- end }}', start));

  it('renders the three variables inside one guard on the job meta, and nowhere else', () => {
    expect(start).toBeGreaterThanOrEqual(0);
    expect(template.split(GUARD)).toHaveLength(2);
    const unguarded = template.replace(guarded, '');
    for (const key of AGENT_KEYS) {
      expect(envTemplateKeys(guarded).has(key), key).toBe(true);
      expect(envTemplateKeys(unguarded).has(key), key).toBe(false);
    }
  });

  it('listens on every interface at the port of the job meta', () => {
    expect(guarded).toContain(
      '\nBRIDGE_AGENT_CHANNEL_LISTEN_ADDR=0.0.0.0:{{ env "NOMAD_META_zctrl_agent_channel_port" }}\n',
    );
  });

  it('dials the DNS-only host on 443, and keeps the install URL on the admin host behind Cloudflare', () => {
    expect(guarded).toContain('\nBRIDGE_AGENT_CHANNEL_ENDPOINT={{ env "NOMAD_META_zctrl_agent_base_url" }}:443\n');
    expect(guarded).toContain('\nBRIDGE_AGENT_INSTALL_BASE_URL=https://{{ env "NOMAD_META_admin_base_url" }}\n');
  });

  it('names no CA file for the installer: the Hydra root is not pinned', () => {
    expect(guarded).not.toContain('ZCTRL_AGENT_HUB_CA_FILE');
    expect(envTemplateKeys(template).has('ZCTRL_AGENT_HUB_CA_FILE')).toBe(false);
    expect(adminGroup()).not.toContain('hub-ca.pem');
  });

  it('is not rendered by the instance job, which has no such meta', () => {
    expect(readTemplate('instance.hcl')).not.toContain('zctrl_agent');
  });

  it('sets no BRIDGE_PKI_VAULT_* variable in any template, and none in the job files: the hub CA work wires the Nomad certificates', () => {
    const files = readdirSync(nomadDir).filter((name) => /\.(tpl|hcl)$/.test(name));

    expect(files.length).toBeGreaterThan(0);
    for (const name of files.filter((file) => file.endsWith('.tpl'))) {
      const keys = [...envTemplateKeys(readTemplate(name))].filter((key) => key.startsWith('BRIDGE_PKI_VAULT'));
      expect(keys, name).toEqual([]);
    }
    for (const name of files.filter((file) => file.endsWith('.hcl'))) {
      expect(readTemplate(name), name).not.toContain('BRIDGE_PKI_VAULT');
    }
  });
});

describe.skipIf(!hasFiles)('zone setup keys of the hub and the admin', () => {
  const adminTemplate = readTemplate('zone-setup.env.tpl');
  const hubTemplate = readTemplate('zone-redis.env.tpl');
  const job = () => readTemplate('hub.hcl');
  const code = (template: string) =>
    template
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .join('\n');
  const rendersIn = (group: string, name: string) => groupBody(job(), group).includes(`file("nomad/${name}")`);

  it('renders the flag and both keys for admin-api only when the switch is on and the record holds both keys', () => {
    expect(adminTemplate).toContain(GUARD);
    expect(adminTemplate).toContain('{{ with env "NOMAD_META_zone_secrets_path" }}{{ with secret . }}');
    expect(adminTemplate).toContain('{{ with index $data "at_rest_key" }}');
    expect(adminTemplate).toContain('{{ with index $data "redis_credential_key" }}');
    expect(adminTemplate).toContain(`\n${SETUP_FLAG}=true\n`);
    expect(adminTemplate).toContain(`\n${AT_REST_KEY}={{ $atRest }}\n`);
    expect(adminTemplate).toContain(`\n${REDIS_KEY}={{ . }}\n`);
    expect(adminTemplate.indexOf(GUARD)).toBeLessThan(adminTemplate.indexOf('with secret'));
    expect(adminTemplate.indexOf('with index $data "redis_credential_key"')).toBeLessThan(
      adminTemplate.indexOf(`${SETUP_FLAG}=`),
    );
    expect([...envTemplateKeys(adminTemplate)].sort()).toEqual([...ZONE_KEYS].sort());
  });

  it('renders the flag and only the Redis credential key for the hub app, when the record holds that key', () => {
    expect(hubTemplate).toContain(GUARD);
    expect(hubTemplate).toContain('{{ with env "NOMAD_META_zone_secrets_path" }}{{ with secret . }}');
    expect(hubTemplate).toContain('{{ with index .Data.data "redis_credential_key" }}');
    expect(hubTemplate).toContain(`\n${SETUP_FLAG}=true\n`);
    expect(hubTemplate).toContain(`\n${REDIS_KEY}={{ . }}\n`);
    expect(hubTemplate.indexOf(GUARD)).toBeLessThan(hubTemplate.indexOf('with secret'));
    expect([...envTemplateKeys(hubTemplate)].sort()).toEqual([SETUP_FLAG, REDIS_KEY].sort());
  });

  it('never reads the at-rest key in the hub template', () => {
    expect(envTemplateKeys(hubTemplate).has(AT_REST_KEY)).toBe(false);
    expect(code(hubTemplate)).not.toContain('at_rest_key');
    expect(code(hubTemplate)).not.toContain(AT_REST_KEY);
  });

  it('gives the admin task the admin template, the hub app task the hub template, and the staff task neither', () => {
    expect(rendersIn('admin', 'zone-setup.env.tpl')).toBe(true);
    expect(rendersIn('admin', 'zone-redis.env.tpl')).toBe(false);
    expect(rendersIn('app', 'zone-redis.env.tpl')).toBe(true);
    expect(rendersIn('app', 'zone-setup.env.tpl')).toBe(false);
    expect(rendersIn('staff', 'zone-setup.env.tpl')).toBe(false);
    expect(rendersIn('staff', 'zone-redis.env.tpl')).toBe(false);
    expect(job().match(/zone-setup\.env\.tpl/g)).toHaveLength(1);
    expect(job().match(/zone-redis\.env\.tpl/g)).toHaveLength(1);
    expect(job().match(/zone_secrets_path\s+= "/g)).toHaveLength(1);
  });

  it('names neither the at-rest key nor the zone secrets record in the hub app or staff group', () => {
    // The group body covers inline `data = <<-EOF` templates. The job meta that holds zone_secrets_path is outside
    // every group. A new inline template that reads the record, or names its at-rest key, fails here.
    for (const group of ['app', 'staff']) {
      const body = groupBody(job(), group);

      expect(body.length, group).toBeGreaterThan(0);
      for (const word of ['at_rest_key', AT_REST_KEY, 'zone-secrets']) {
        expect(body, `${group} ${word}`).not.toContain(word);
      }
    }
  });

  it('names neither the at-rest key nor the zone secrets record in any file template of the hub app or staff task', () => {
    // zone-redis.env.tpl may name zone_secrets_path and redis_credential_key, and nothing else of the record.
    for (const group of ['app', 'staff']) {
      const names = [...groupBody(job(), group).matchAll(/file\("nomad\/([^"]+)"\)/g)].map((match) => match[1] ?? '');

      expect(names.length, group).toBeGreaterThan(0);
      for (const name of names) {
        const text = readTemplate(name);

        expect(envTemplateKeys(text).has(AT_REST_KEY), `${group} ${name} key`).toBe(false);
        for (const word of ['at_rest_key', AT_REST_KEY, 'zone-secrets']) {
          expect(text, `${group} ${name} ${word}`).not.toContain(word);
        }
      }
    }
    expect(hubTemplate).toContain('"redis_credential_key"');
    expect(hubTemplate).toContain('NOMAD_META_zone_secrets_path');
  });

  it('reads the path that terraform writes, as the boss namespace', () => {
    const terraform = terraformFile('zone-secrets.tf');
    const path = /zone_secrets_path\s+= "etc\/data\/([^"]+)"/.exec(job())?.[1];

    expect(path).toBe('boss/zone-secrets');
    expect(terraform).toContain('mount        = "etc"');
    expect(terraform).toContain(`name         = "${path}"`);
    expect(terraform).toMatch(/at_rest_key\s+= random_id\.zone_secrets_at_rest_key\.b64_std/);
    expect(terraform).toMatch(/redis_credential_key\s+= random_id\.zone_redis_credential_key\.b64_std/);
  });

  it('sets each key in no other template of any task', () => {
    const owners = new Map([
      [AT_REST_KEY, ['zone-setup.env.tpl']],
      [REDIS_KEY, ['zone-setup.env.tpl', 'zone-redis.env.tpl']],
      [SETUP_FLAG, ['zone-setup.env.tpl', 'zone-redis.env.tpl']],
    ]);

    for (const name of readdirSync(nomadDir).filter((file) => file.endsWith('.tpl'))) {
      for (const [key, allowed] of owners)
        expect(envTemplateKeys(readTemplateIfPresent(name)).has(key) && !allowed.includes(name), `${name} ${key}`).toBe(
          false,
        );
    }
  });
});

const hasGo = spawnSync('go', ['version'], { stdio: 'ignore' }).status === 0;
const RENDER_MAIN = `package main

import (
	"encoding/json"
	"fmt"
	"os"
	"text/template"
)

type secret struct{ Data map[string]interface{} }

func main() {
	text, _ := os.ReadFile(os.Args[1])
	var fixture struct {
		Meta   map[string]string
		Record map[string]interface{}
	}
	if err := json.Unmarshal([]byte(os.Args[2]), &fixture); err != nil {
		panic(err)
	}
	funcs := template.FuncMap{
		"env": func(name string) string { return fixture.Meta[name] },
		"secret": func(path string) *secret {
			if fixture.Record == nil {
				return nil
			}
			return &secret{Data: map[string]interface{}{"data": fixture.Record}}
		},
	}
	tpl, err := template.New("t").Funcs(funcs).Parse(string(text))
	if err != nil {
		panic(err)
	}
	if err := tpl.Execute(os.Stdout, nil); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
`;

describe.skipIf(!hasFiles || !hasGo)('zone env templates rendered through Go text/template', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zone-render-'));
  writeFileSync(join(dir, 'main.go'), RENDER_MAIN);
  const keys = { at_rest_key: 'AT-REST', redis_credential_key: 'REDIS-CRED' };
  const render = (template: string, switchOn: boolean, record: Record<string, string> | null): string[] => {
    const meta = {
      NOMAD_META_zctrl_agent_channel_enabled: switchOn ? 'true' : 'false',
      NOMAD_META_zone_secrets_path: 'etc/data/boss/zone-secrets',
    };
    const result = spawnSync(
      'go',
      ['run', 'main.go', resolve(nomadDir, template), JSON.stringify({ Meta: meta, Record: record })],
      { cwd: dir, encoding: 'utf8' },
    );

    expect(result.stderr, template).toBe('');
    expect(result.status, template).toBe(0);
    return result.stdout.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));
  };
  const without = (key: string) => Object.fromEntries(Object.entries(keys).filter(([name]) => name !== key));

  it('renders the flag and both keys for admin-api only when the switch is on and the record holds both', () => {
    const template = 'zone-setup.env.tpl';

    expect(render(template, true, keys)).toEqual([
      `${SETUP_FLAG}=true`,
      `${AT_REST_KEY}=AT-REST`,
      `${REDIS_KEY}=REDIS-CRED`,
    ]);
    expect(render(template, false, keys)).toEqual([]);
    expect(render(template, true, null)).toEqual([]);
    expect(render(template, true, without('at_rest_key'))).toEqual([]);
    expect(render(template, true, without('redis_credential_key'))).toEqual([]);
  });

  it('renders the flag and only the Redis credential key for the hub app, and never the at-rest key', () => {
    const template = 'zone-redis.env.tpl';

    expect(render(template, true, keys)).toEqual([`${SETUP_FLAG}=true`, `${REDIS_KEY}=REDIS-CRED`]);
    expect(render(template, true, without('at_rest_key'))).toEqual([`${SETUP_FLAG}=true`, `${REDIS_KEY}=REDIS-CRED`]);
    expect(render(template, false, keys)).toEqual([]);
    expect(render(template, true, null)).toEqual([]);
    expect(render(template, true, without('redis_credential_key'))).toEqual([]);
  });
});

describe.skipIf(!hasFiles)('per-env switch of the agent channel', () => {
  it('has one switch entry for each nomadvars file, and no other', () => {
    expect(nomadvarsEnvs.length).toBeGreaterThan(0);
    expect(Object.keys(boolMap('agent_channel_by_env')).sort()).toEqual([...nomadvarsEnvs].sort());
  });

  it('turns the channel off in prod, which runs two admin allocations', () => {
    expect(boolMap('agent_channel_by_env').prod).toBe(false);
    expect(adminCount('prod')).toBeGreaterThan(1);
  });

  it('keeps the channel off in every env until the hub-controlled agent-channel CA lands', () => {
    // Traefik can only offer a pki/hydra certificate, and that CA is the Hydra Root CA: nobody pins it. Turning an
    // env on here tells installers about a channel with no safe pin. Change this test with the CA work, not before.
    expect(Object.values(boolMap('agent_channel_by_env'))).toEqual(nomadvarsEnvs.map(() => false));
    expect(readTemplate('hub.hcl')).toContain('agent_channel_by_env  = { dev = false, stg = false, prod = false }');
  });

  it.each(nomadvarsEnvs)('keeps %s off unless it has one admin allocation', (env) => {
    if (boolMap('agent_channel_by_env')[env] === true) expect(adminCount(env)).toBe(1);
  });

  it('keeps the switch out of the nomadvars files that docs.hcl and connect.hcl also read', () => {
    for (const env of nomadvarsEnvs) expect(readTemplate(`nomadvars/${env}.nomadvars`)).not.toContain('zctrl_agent');
  });
});

describe.skipIf(!hasFiles)('terraform of the agent channel', () => {
  const zone = () => terraformFile('zone-secrets.tf');
  const lb = () => terraformFile('load-balancer.tf');

  it.each([
    ['zone_secrets_at_rest_key', 'at_rest_key'],
    ['zone_redis_credential_key', 'redis_credential_key'],
  ])('generates %s as 32 random bytes in base64, never rotated or destroyed, and writes it as %s', (resource, key) => {
    const block = new RegExp(`resource "random_id" "${resource}" \\{[\\s\\S]*?\\n\\}`).exec(zone())?.[0] ?? '';

    expect(block).toMatch(/byte_length = 32\b/);
    expect(block).toContain('prevent_destroy = true');
    expect(zone()).toMatch(new RegExp(`${key}\\s+= random_id\\.${resource}\\.b64_std`));
  });

  it('has no rotation resource and no keepers for the keys', () => {
    expect(zone()).not.toContain('resource "time_rotating"');
    expect(zone()).not.toMatch(/keepers\s*=/);
  });

  it('writes both keys to the one record etc/boss/zone-secrets, with disable_read', () => {
    expect(zone()).toContain('resource "vault_kv_secret_v2" "zone_secrets" {');
    expect(zone()).toMatch(/name\s+= "boss\/zone-secrets"/);
    expect(zone()).toMatch(/disable_read\s+= true/);
    expect(
      zone()
        .match(/jsonencode\(\{([^}]*)\}\)/)?.[1]
        ?.match(/^\s*(\w+)\s+=/gm)
        ?.map((line) => line.replace(/\s*=$/, '').trim()),
    ).toEqual(['at_rest_key', 'redis_credential_key']);
  });

  it('has a DNS-only CNAME for the channel host, to a Traffic Manager profile over the Traefik hosts', () => {
    const record = /resource "cloudflare_dns_record" "zctrl_agent" \{[\s\S]*?\n\}/.exec(lb())?.[0] ?? '';

    expect(lb()).toMatch(/zctrl_agent_fqdn = "zctrl-agent\.\$\{var\.hh_env\}\./);
    expect(record).toMatch(/proxied\s+= false/);
    expect(record).toMatch(/type\s+= "CNAME"/);
    expect(record).toContain('name    = local.zctrl_agent_fqdn');
    expect(record).toContain('content = module.gslb_zctrl_agent.fqdn');
    expect(lb()).toContain(
      'for endpoint in local.traefik_endpoints : merge(endpoint, { fqdn = local.zctrl_agent_fqdn })',
    );
  });

  it('probes TCP 443, because the listener speaks gRPC', () => {
    const module = /module "gslb_zctrl_agent" \{[\s\S]*?\n\}/.exec(lb())?.[0] ?? '';

    expect(module).toMatch(/protocol\s+= "TCP"/);
    expect(module).toMatch(/frontend_port\s+= 443/);
    expect(module).toMatch(/status_codes\s+= \[\]/);
  });

  it('has the private zone record that the other hosts have', () => {
    const record = /resource "azurerm_private_dns_cname_record" "zctrl_agent" \{[\s\S]*?\n\}/.exec(lb())?.[0] ?? '';

    expect(record).toContain('name                = "zctrl-agent"');
    expect(record).toContain('record              = module.gslb_zctrl_agent.fqdn');
  });

  it('adds no proxied record for the channel host', () => {
    const services = /\n {2}services = \{[\s\S]*?\n {2}\}\n/.exec(lb())?.[0] ?? '';
    const records = [...lb().matchAll(/\nresource "cloudflare_dns_record" "\w+" \{[\s\S]*?\n\}\n/g)]
      .map((match) => match[0])
      .filter((block) => block.includes('zctrl'));

    expect(services).toContain('admin = {');
    expect(services).not.toContain('zctrl');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatch(/\n\s+proxied = false\n/);
  });

  it.skipIf(!hasTerraform)('is formatted as terraform fmt writes it', () => {
    const result = spawnSync('terraform', ['fmt', '-check', '-diff', 'zone-secrets.tf', 'load-balancer.tf'], {
      cwd: terraformDir,
      encoding: 'utf8',
    });

    expect(result.status, result.stdout + result.stderr).toBe(0);
  });
});

interface Group {
  Name: string;
  Networks: Array<{ DynamicPorts?: Array<{ Label: string; To: number }> }>;
  Services: Array<{
    Name: string;
    PortLabel: string;
    Tags: string[];
    Checks: Array<{ Type: string; CheckRestart: unknown }>;
  }>;
  Tasks: Array<{ Config: { ports: string[] }; Templates: Array<{ DestPath: string }> }>;
}
interface Rendered {
  status: number | null;
  stderr: string;
  job?: { Meta: Record<string, string>; TaskGroups: Group[] };
}

describe.skipIf(!hasFiles || !hasNomad)('rendered hub job (nomad job run -output, offline)', () => {
  const repoRoot = resolve(nomadDir, '..');

  /** Parses nomad/hub.hcl, or a copy of it with `edit` applied, for one env. */
  const render = (env: string, edit?: (spec: string) => string): Rendered => {
    let file = 'nomad/hub.hcl';
    if (edit !== undefined) {
      file = join(mkdtempSync(join(tmpdir(), 'hub-job-')), 'hub.hcl');
      writeFileSync(file, edit(readTemplate('hub.hcl')));
    }
    const result = spawnSync(
      'nomad',
      [
        'job',
        'run',
        '-output',
        `-var-file=nomad/nomadvars/${env}.nomadvars`,
        `-var=hh_env=${env}`,
        '-var=service_img=hub:test',
        '-var=admin_img=admin:test',
        file,
      ],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    return {
      status: result.status,
      stderr: result.stderr,
      ...(result.status === 0 ? { job: JSON.parse(result.stdout).Job } : {}),
    };
  };
  const admin = (rendered: Rendered) => {
    const group = rendered.job?.TaskGroups.find((candidate) => candidate.Name === 'admin');
    if (group === undefined || rendered.job === undefined) throw new Error(`no admin group: ${rendered.stderr}`);
    return { meta: rendered.job.Meta, group };
  };
  const agentService = (group: Group) => group.Services.find((candidate) => candidate.Name === SERVICE);
  const on = (env: string) => (spec: string) =>
    spec.replace(new RegExp(`(agent_channel_by_env\\s*=\\s*\\{[^}]*\\b${env} = )false`), '$1true');
  const templates = (group: Group) => group.Tasks[0]?.Templates.map((template) => template.DestPath) ?? [];

  it.each(['dev', 'stg'])('renders the agent port and the host router in %s', (env) => {
    const { meta, group } = admin(render(env, on(env)));
    const service = agentService(group);
    const rule = service?.Tags.find((tag) => tag.startsWith(`traefik.http.routers.${SERVICE}.rule=`)) ?? '';
    const ports = group.Networks.flatMap((network) => network.DynamicPorts ?? []);

    expect(meta.zctrl_agent_channel_enabled).toBe('true');
    expect(meta.zone_secrets_path).toBe('etc/data/boss/zone-secrets');
    expect(ports).toContainEqual(expect.objectContaining({ Label: 'agent', To: 9082 }));
    expect(service?.PortLabel).toBe('agent');
    expect(rule.startsWith(`traefik.http.routers.${SERVICE}.rule=Host(\`zctrl-agent.${env}.`)).toBe(true);
    expect(rule.endsWith('`)')).toBe(true);
    expect(rule).not.toContain('PathPrefix');
    expect(meta.zctrl_agent_base_url.startsWith(`zctrl-agent.${env}.`)).toBe(true);
    expect(service?.Tags).toContain('traefik.tls.cert=auto');
    expect(service?.Tags).toContain(`traefik.tls.cert.hostname=${meta.zctrl_agent_base_url}`);
    expect(service?.Tags).toContain(`traefik.http.services.${SERVICE}.loadbalancer.server.scheme=h2c`);
    expect(service?.Checks.map((check) => [check.Type, check.CheckRestart])).toEqual([['tcp', null]]);
    expect(templates(group)).not.toContain('${NOMAD_SECRETS_DIR}/hub-ca.pem');
  });

  it('renders no middleware tag on the agent service', () => {
    for (const env of ['dev', 'stg']) {
      const service = agentService(admin(render(env, on(env))).group);
      expect(service?.Tags.filter((tag) => /ipallowlist|\.middlewares=|\.middlewares\./.test(tag))).toEqual([]);
    }
  });

  it('renders the admin zone template in the admin task, the hub one in the app task, and none in staff', () => {
    const groups = new Map(
      (render('dev', on('dev')).job?.TaskGroups ?? []).map((group) => [group.Name, templates(group)]),
    );

    expect(groups.get('admin')).toContain('secrets/zone-setup.env');
    expect(groups.get('admin')).not.toContain('secrets/zone-redis.env');
    expect(groups.get('app')).toContain('secrets/zone-redis.env');
    expect(groups.get('app')).not.toContain('secrets/zone-setup.env');
    expect(groups.get('staff')).toBeDefined();
    expect(groups.get('staff')).not.toContain('secrets/zone-setup.env');
    expect(groups.get('staff')).not.toContain('secrets/zone-redis.env');
  });

  it.each(['dev', 'stg', 'prod'])('renders no agent port or service in %s while the switch is off', (env) => {
    const { meta, group } = admin(render(env));

    expect(meta.zctrl_agent_channel_enabled).toBe('false');
    expect(group.Services.map((service) => service.Name)).toEqual(['boss-admin']);
    expect(group.Networks.flatMap((network) => network.DynamicPorts ?? []).map((port) => port.Label)).toEqual(['http']);
    expect(group.Tasks[0]?.Config.ports).toEqual(['http']);
    expect(templates(group)).not.toContain('${NOMAD_SECRETS_DIR}/hub-ca.pem');
  });

  it('parses prod with the switch on, with no middleware', () => {
    const rendered = render('prod', (spec) => spec.replace('prod = false }', 'prod = true }'));
    const { meta, group } = admin(rendered);

    expect(meta.zctrl_agent_channel_enabled).toBe('true');
    expect(agentService(group)?.Tags.filter((tag) => /ipallowlist|middlewares/.test(tag))).toEqual([]);
  });
});
