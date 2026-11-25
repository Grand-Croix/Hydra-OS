import { parse } from 'smol-toml';
import { describe, expect, it } from 'vitest';

import { TELEGRAF_ADDENDUM_MAX_BYTES, validateTelegrafAddendum } from '../telegraf-addendum';

function errorsOf(text: string, localAddresses?: ReadonlySet<string>): string[] {
  const result = validateTelegrafAddendum(text, { localAddresses });
  return result.ok ? [] : result.errors;
}

const SNMP = `
[[inputs.snmp]]
  agents = ["udp://10.20.0.5:161"]
  interval = "60s"
  [[inputs.snmp.field]]
    name = "uptime"
    oid = "1.3.6.1.2.1.1.3.0"
`;

describe('validateTelegrafAddendum', () => {
  it('accepts an allowlisted input and tags it so prototype series are identifiable', () => {
    const result = validateTelegrafAddendum(SNMP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const doc = parse(result.toml);
    expect(doc).toEqual({
      inputs: {
        snmp: [
          {
            agents: ['udp://10.20.0.5:161'],
            interval: '60s',
            field: [{ name: 'uptime', oid: '1.3.6.1.2.1.1.3.0' }],
            tags: { origin: 'addendum' },
          },
        ],
      },
    });
  });

  it('keeps operator tags, including source, but always overrides origin', () => {
    const result = validateTelegrafAddendum(
      '[[inputs.ping]]\nurls = ["10.0.0.1"]\n[inputs.ping.tags]\nteam = "infra"\nsource = "snmp"\norigin = "mine"\n',
    );
    expect(result.ok && parse(result.toml)).toEqual({
      inputs: { ping: [{ urls: ['10.0.0.1'], tags: { team: 'infra', source: 'snmp', origin: 'addendum' } }] },
    });
  });

  it.each(['exec', 'execd', 'file', 'tail'])(
    'rejects inputs.%s, which can run commands or read host files',
    (plugin) => {
      expect(errorsOf(`[[inputs.${plugin}]]\ncommands = ["id"]\n`)).toEqual([
        expect.stringContaining(`inputs.${plugin} is not allowed`),
      ]);
    },
  );

  it.each(['outputs.http', 'processors.starlark', 'aggregators.minmax', 'agent'])(
    'rejects top-level %s so the addendum cannot redirect or rewrite generated metrics',
    (table) => {
      expect(errorsOf(`[[inputs.ping]]\nurls = ["10.0.0.1"]\n[${table}]\nx = 1\n`)).toEqual([
        expect.stringContaining(`found top-level "${table.split('.')[0]}"`),
      ]);
    },
  );

  it('rejects bare keys, which would attach to the last generated table when appended', () => {
    expect(errorsOf('interval = "1s"\n[[inputs.ping]]\nurls = ["10.0.0.1"]\n')).toEqual([
      expect.stringContaining('found top-level "interval"'),
    ]);
  });

  it('rejects env and secret-store references that telegraf would expand', () => {
    expect(errorsOf('[[inputs.http]]\nurls = ["https://${HOST}/"]\n')).toEqual([
      expect.stringContaining('environment variables'),
    ]);
    expect(errorsOf('[[inputs.http]]\nurls = ["https://x/"]\npassword = "@{vault:pw}"\n')).toEqual([
      expect.stringContaining('secret references'),
    ]);
  });

  it.each([
    'http://127.0.0.1:8080/api/monitoring/bmc/credentials',
    'http://localhost:8090/',
    'http://[::1]:8080/',
    'http://169.254.169.254/latest/meta-data',
    'http://0x7f000001/',
    'http://127.1/',
  ])('rejects %s, which would reach the zone controller host or its metadata', (url) => {
    expect(errorsOf(`[[inputs.http]]\nurls = ["${url}"]\n`)).toHaveLength(1);
  });

  it('checks scheme-less agent and address fields too', () => {
    expect(errorsOf('[[inputs.net_response]]\nprotocol = "tcp"\naddress = "127.0.0.1:8080"\n')).toEqual([
      'inputs.net_response[0].address: 127.0.0.1 is loopback',
    ]);
    expect(errorsOf('[[inputs.snmp]]\nagents = ["fe80::1"]\n')).toEqual([
      'inputs.snmp[0].agents: fe80::1 is link-local',
    ]);
  });

  it('checks urls nested anywhere in the input, not just the main address field', () => {
    expect(
      errorsOf('[[inputs.http]]\nurls = ["https://10.0.0.9/"]\nhttp_proxy_url = "http://127.0.0.1:3128"\n'),
    ).toEqual(['inputs.http[0].http_proxy_url: 127.0.0.1 is loopback']);
  });

  it('rejects addresses of the host telegraf runs on when the caller knows them', () => {
    expect(errorsOf('[[inputs.ping]]\nurls = ["10.20.0.2"]\n', new Set(['10.20.0.2']))).toEqual([
      'inputs.ping[0].urls: 10.20.0.2 is an address of this host',
    ]);
  });

  // exec-mode ping runs this binary with these arguments, which would give an addendum a shell on the zone controller host
  it.each(['binary', 'arguments'])('rejects ping %s, which picks the program telegraf runs', (key) => {
    expect(errorsOf(`[[inputs.ping]]\nurls = ["10.0.0.9"]\n${key} = ["/bin/sh"]\n`)).toEqual([
      `inputs.ping[0].${key} is not allowed`,
    ]);
  });

  it('rejects a reference spelled with a toml escape, which decodes past the raw-text check', () => {
    expect(errorsOf('[[inputs.http]]\nurls = ["https://10.0.0.9/"]\nusername = "\\u0024{HOME}"\n')).toEqual([
      'inputs.http[0].username: environment variables and secret references are not allowed',
    ]);
  });

  it.each([
    ['0:0:0:0:0:0:0:1', 'loopback'],
    ['fe80::1%eth0', 'link-local'],
    ['::ffff:7f00:1', 'loopback'],
    ['0:0:0:0:0:ffff:169.254.169.254', 'link-local'],
  ])('rejects %s however the ipv6 address is spelled', (agent, reason) => {
    expect(errorsOf(`[[inputs.snmp]]\nagents = ["${agent}"]\n`)).toEqual([
      `inputs.snmp[0].agents: ${agent} is ${reason}`,
    ]);
  });

  it('matches a host address spelled differently from the one the caller passed', () => {
    expect(errorsOf('[[inputs.snmp]]\nagents = ["2001:db8:0:0:0:0:0:5"]\n', new Set(['2001:db8::5']))).toEqual([
      'inputs.snmp[0].agents: 2001:db8:0:0:0:0:0:5 is an address of this host',
    ]);
  });

  it.each(['bearer_token', 'tls_key', 'kubeconfig', 'password_file'])(
    'rejects %s, which reads a file on the host',
    (key) => {
      expect(
        errorsOf(`[[inputs.prometheus]]\nurls = ["http://10.0.0.9:9100/metrics"]\n${key} = "/secrets/x"\n`),
      ).toEqual([`inputs.prometheus[0].${key} is not allowed`]);
    },
  );

  it('rejects prometheus target discovery, which scrapes hosts the addendum never names', () => {
    expect(errorsOf('[[inputs.prometheus]]\nmonitor_kubernetes_pods = true\n')).toEqual([
      'inputs.prometheus[0].monitor_kubernetes_pods is not allowed',
    ]);
  });

  it('enforces the minimum interval so a prototype cannot hammer devices', () => {
    expect(errorsOf('[[inputs.ping]]\nurls = ["10.0.0.1"]\ninterval = "500ms"\n')).toEqual([
      'inputs.ping[0].interval must be at least 10s',
    ]);
    expect(errorsOf('[[inputs.ping]]\nurls = ["10.0.0.1"]\ninterval = "1m30s"\n')).toEqual([]);
    expect(errorsOf('[[inputs.ping]]\nurls = ["10.0.0.1"]\ninterval = "soon"\n')).toEqual([
      'inputs.ping[0].interval must be a duration like "60s"',
    ]);
  });

  it('rejects a bare number interval, whose unit telegraf versions disagree on', () => {
    expect(errorsOf('[[inputs.ping]]\nurls = ["10.0.0.1"]\ninterval = 10\n')).toEqual([
      'inputs.ping[0].interval must be a duration like "60s"',
    ]);
  });

  it('requires array-of-tables inputs', () => {
    expect(errorsOf('[inputs.ping]\nurls = ["10.0.0.1"]\n')).toEqual([
      'inputs.ping must be declared as [[inputs.ping]] tables',
    ]);
  });

  it('rejects empty, oversized and unparseable addenda', () => {
    expect(errorsOf('# nothing here\n')).toEqual(['addendum has no [[inputs.*]] tables']);
    expect(errorsOf(`#${'x'.repeat(TELEGRAF_ADDENDUM_MAX_BYTES)}`)).toEqual([
      `addendum exceeds ${TELEGRAF_ADDENDUM_MAX_BYTES} bytes`,
    ]);
    expect(errorsOf('[[inputs.ping]\n')).toEqual([expect.stringContaining('invalid TOML')]);
  });
});
