// proves the boot rules PA1 to PA9 of plugin path aliases, the lookup by method and path, and the boot log.
// each case uses plain data: declared entries, a served route list and hand-written aliases.
import type { PluginPathAlias } from '@hydrahost/plugin-sdk';
import { contract } from '@repo/api-client';
import { describe, expect, it, vi } from 'vitest';

import { API_DOCS_ROUTES } from '../../common/docs-paths';
import {
  buildPathAliases,
  contractRoutes,
  describePathAliases,
  PATH_ALIAS_RULES,
  PathAliasError,
  PathAliasTable,
  type PathAlias,
  type PathAliasSource,
  type ServedRoute,
} from '../path-alias-table';

const SERVED: ServedRoute[] = [
  { pluginId: 'acme', method: 'GET', path: '/api/v1/plugins/acme/servers/:id/jobs' },
  { pluginId: 'acme', method: 'POST', path: '/api/v1/plugins/acme/servers/:id/notes' },
  { pluginId: 'acme', method: 'ALL', path: '/api/v1/plugins/acme/proxy' },
  { pluginId: 'other', method: 'GET', path: '/api/v1/plugins/other/things' },
  { method: 'PATCH', path: '/api/v1/admin/interruptible-evictions/:requestId/authorize' },
];

const JOBS: PluginPathAlias = {
  domain: 'servers',
  method: 'GET',
  from: '/api/v1/admin/servers/:id/jobs',
  to: '/api/v1/plugins/acme/servers/:id/jobs',
  since: '2026-01-01',
  endsOn: '2027-01-01',
};

const OFFERS: PluginPathAlias = {
  domain: 'offers',
  method: 'GET',
  from: '/api/v1/offers/:id',
  to: '/api/v1/plugins/acme/servers/:id/jobs',
  since: '2026-11-17',
  endsOn: '2027-05-17',
};

function acme(...declared: unknown[]): PathAliasSource[] {
  return [{ pluginId: 'acme', declared }];
}

function problemsOf(sources: readonly PathAliasSource[], served: readonly ServedRoute[] = SERVED): readonly string[] {
  try {
    buildPathAliases(sources, served);
  } catch (error) {
    if (error instanceof PathAliasError) return error.problems;
    throw error;
  }
  return [];
}

function alias(from: string, to: string, method: PathAlias['method'] = 'GET'): PathAlias {
  return {
    pluginId: 'acme',
    domain: 'servers',
    method,
    from,
    to,
    deprecatedAt: new Date('2026-01-01T00:00:00Z'),
    endsAt: new Date('2027-01-01T00:00:00Z'),
  };
}

const BEFORE_END = new Date('2026-06-01T00:00:00Z');

function of(pluginId: string, method: PathAlias['method'], from: string): PathAlias {
  const params = from.split('/').filter((segment) => segment.startsWith(':'));
  return { ...alias(from, ['/api/v1/plugins', pluginId, 'moved', ...params].join('/'), method), pluginId };
}

function tableOf(...aliases: PathAlias[]): PathAliasTable {
  const table = new PathAliasTable();
  table.load(aliases);
  return table;
}

describe('buildPathAliases', () => {
  it('accepts a valid entry and gives its dates at midnight UTC', () => {
    const [built] = buildPathAliases(acme(JOBS), SERVED);

    expect(built).toMatchObject({ pluginId: 'acme', domain: 'servers', method: 'GET', from: JOBS.from, to: JOBS.to });
    expect(built.deprecatedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(built.endsAt.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('gives no alias for a plugin that declares none', () => {
    expect(buildPathAliases([{ pluginId: 'acme', declared: undefined }], SERVED)).toEqual([]);
  });

  it('PA1 for a value that is not a list', () => {
    expect(problemsOf([{ pluginId: 'acme', declared: 'nope' }])).toEqual([
      `[PA1] Plugin "acme": ${PATH_ALIAS_RULES.PA1}.`,
    ]);
  });

  it('PA1 for an entry that is not an object', () => {
    expect(problemsOf(acme('nope'))).toEqual([`[PA1] Plugin "acme": ${PATH_ALIAS_RULES.PA1}.`]);
  });

  it.each([
    ['an unknown field', { ...JOBS, host: 'staff' }],
    ['the method HEAD', { ...JOBS, method: 'HEAD' }],
    ['the domain Servers', { ...JOBS, domain: 'Servers' }],
    ['the day 2026-02-31', { ...JOBS, since: '2026-02-31' }],
    ['the day 2026-13-01', { ...JOBS, endsOn: '2026-13-01' }],
  ])('PA1 for an entry with %s', (_label, entry) => {
    const problems = problemsOf(acme(entry));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^\[PA1\] Plugin "acme" path alias /);
    expect(problems[0]).toContain(JOBS.from);
  });

  it.each([
    '/api/v1/admin',
    '/api/v1/admin/a/../b',
    '/api/v1/admin/a/./b',
    '/api/v1/admin/a//b',
    '/api/v1/admin/a/*rest',
    '/api/v1/admin/:id/x/:id',
    '/api/v1/plugins/acme/servers/:id/jobs',
    '/api/v1/:area/jobs',
    '/x/api/v1/admin/servers/:id/jobs',
  ])('PA2 for the source %s', (from) => {
    const problems = problemsOf(acme({ ...JOBS, from }));

    expect(problems.some((problem) => problem.startsWith(`[PA2] Plugin "acme" path alias GET ${from} `))).toBe(true);
  });

  it.each([
    ['that no route has', { to: '/api/v1/plugins/acme/servers/:id/job' }],
    ['that is a route of another plugin', { from: '/api/v1/admin/things', to: '/api/v1/plugins/other/things' }],
    ['whose route has another method', { method: 'POST' }],
  ])('PA3 for a target %s', (_label, change) => {
    const entry = { ...JOBS, ...change };

    expect(problemsOf(acme(entry))).toEqual([
      `[PA3] Plugin "acme" path alias ${entry.method} ${entry.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA3}.`,
    ]);
  });

  it('PA3 for a target that is a route of the plugin outside its plugin prefix', () => {
    const served = [...SERVED, { pluginId: 'acme', method: 'GET', path: '/api/v1/legacy/servers/:id/jobs' }];
    const entry = { ...JOBS, to: '/api/v1/legacy/servers/:id/jobs' };

    expect(problemsOf(acme(entry), served)).toEqual([
      `[PA3] Plugin "acme" path alias GET ${JOBS.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA3}.`,
    ]);
  });

  it('PA3 for a target below the prefix of another plugin that the declaring plugin serves', () => {
    const served = [...SERVED, { pluginId: 'acme', method: 'GET', path: '/api/v1/plugins/other/servers/:id/jobs' }];
    const entry = { ...JOBS, to: '/api/v1/plugins/other/servers/:id/jobs' };

    expect(problemsOf(acme(entry), served)).toHaveLength(1);
    expect(problemsOf(acme(entry), served)[0]).toMatch(/^\[PA3\] Plugin "acme" /);
  });

  it('PA3 for a target below the own prefix that only another plugin serves', () => {
    const served = [...SERVED, { pluginId: 'other', method: 'GET', path: '/api/v1/plugins/acme/servers/:id/taken' }];
    const entry = { ...JOBS, to: '/api/v1/plugins/acme/servers/:id/taken' };

    expect(problemsOf(acme(entry), served)).toEqual([
      `[PA3] Plugin "acme" path alias GET ${JOBS.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA3}.`,
    ]);
  });

  it('accepts a target whose route has the method ALL', () => {
    const entry = { ...JOBS, method: 'PUT', from: '/api/v1/admin/proxy', to: '/api/v1/plugins/acme/proxy' };

    expect(buildPathAliases(acme(entry), SERVED)).toHaveLength(1);
  });

  it('PA4 for a source and a target with other parameter names', () => {
    const from = '/api/v1/admin/servers/:serverId/jobs';

    expect(problemsOf(acme({ ...JOBS, from }))).toEqual([
      `[PA4] Plugin "acme" path alias GET ${from} -> ${JOBS.to}: ${PATH_ALIAS_RULES.PA4}.`,
    ]);
  });

  it('PA4 for a target with a wildcard segment', () => {
    const served = [...SERVED, { pluginId: 'acme', method: 'GET', path: '/api/v1/plugins/acme/files/{*path}' }];
    const entry = { ...JOBS, from: '/api/v1/admin/files/:path', to: '/api/v1/plugins/acme/files/{*path}' };

    expect(problemsOf(acme(entry), served)).toEqual([
      `[PA4] Plugin "acme" path alias GET ${entry.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA4}.`,
    ]);
  });

  it.each([
    ['the same pattern as a served route', 'PATCH', '/api/v1/admin/interruptible-evictions/:id/authorize', SERVED],
    [
      'a pattern of parameters that fits a served route',
      'PATCH',
      '/api/v1/admin/interruptible-evictions/:id/:verb',
      SERVED,
    ],
    [
      'a path below a served wildcard route',
      'GET',
      '/api/v1/admin/files/:id/jobs',
      [...SERVED, { method: 'GET', path: '/api/v1/admin/files/{*path}' }],
    ],
    [
      'a path that differs from a served route in letter case only',
      'PATCH',
      '/api/v1/admin/Interruptible-Evictions/:id/Authorize',
      SERVED,
    ],
    [
      'a path that fits a served route of the method ALL',
      'GET',
      '/api/v1/admin/servers/:id/jobs',
      [...SERVED, { pluginId: 'other', method: 'ALL', path: '/api/v1/admin/servers/:serverId/:tab' }],
    ],
  ])('PA5 for %s', (_label, method, from, served) => {
    const entry = { ...JOBS, method, from, to: '/api/v1/plugins/acme/proxy' };

    expect(problemsOf(acme(entry), served)).toContain(
      `[PA5] Plugin "acme" path alias ${method} ${from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA5}.`,
    );
  });

  it('no PA5 for the same pattern with another method', () => {
    const entry = { ...JOBS, from: '/api/v1/admin/interruptible-evictions/:id/authorize' };

    expect(problemsOf(acme(entry))).toEqual([]);
  });

  it('PA6 for two entries of one plugin with the same method and shape', () => {
    const second = { ...JOBS, from: '/api/v1/admin/servers/:id/jobs' };
    const problems = problemsOf(acme(JOBS, second));

    expect(problems).toEqual([
      `[PA6] Plugin "acme" path alias GET ${second.from} -> ${JOBS.to}: ${PATH_ALIAS_RULES.PA6}.`,
    ]);
  });

  it('PA6 for two entries of two plugins with the same method and shape', () => {
    const served = [...SERVED, { pluginId: 'other', method: 'GET', path: '/api/v1/plugins/other/servers/:serverId/x' }];
    const theirs = {
      ...JOBS,
      from: '/api/v1/admin/servers/:serverId/jobs',
      to: '/api/v1/plugins/other/servers/:serverId/x',
    };

    expect(problemsOf([...acme(JOBS), { pluginId: 'other', declared: [theirs] }], served)).toEqual([
      `[PA6] Plugin "other" path alias GET ${theirs.from} -> ${theirs.to}: ${PATH_ALIAS_RULES.PA6}.`,
    ]);
  });

  it('no PA6 for the same shape with another method', () => {
    const notes = { ...JOBS, method: 'POST', to: '/api/v1/plugins/acme/servers/:id/notes' };

    expect(buildPathAliases(acme(JOBS, notes), SERVED)).toHaveLength(2);
  });

  it.each([
    ['equal to', '2027-01-01'],
    ['after', '2027-01-02'],
  ])('PA7 for a first day %s the end day', (_label, since) => {
    expect(problemsOf(acme({ ...JOBS, since }))).toEqual([
      `[PA7] Plugin "acme" path alias GET ${JOBS.from} -> ${JOBS.to}: ${PATH_ALIAS_RULES.PA7}.`,
    ]);
  });

  it.each(['/api/v1/admin/:id/jobs', '/api/v1/admin/:id/servers/jobs', '/api/v1/admin/:id'])(
    'PA8 for the source %s, whose first segment below the root is a parameter',
    (from) => {
      expect(problemsOf(acme({ ...JOBS, from }))).toEqual([
        `[PA8] Plugin "acme" path alias GET ${from} -> ${JOBS.to}: ${PATH_ALIAS_RULES.PA8}.`,
      ]);
    },
  );

  it('PA8 for a source of parameters only, which takes each old path of that length', () => {
    const served = [...SERVED, { pluginId: 'acme', method: 'POST', path: '/api/v1/plugins/acme/c/:a/:b/:c' }];
    const entry = { ...JOBS, method: 'POST', from: '/api/v1/admin/:a/:b/:c', to: '/api/v1/plugins/acme/c/:a/:b/:c' };

    expect(problemsOf(acme(entry), served)).toEqual([
      `[PA8] Plugin "acme" path alias POST ${entry.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA8}.`,
    ]);
  });

  it('no PA8 for a parameter behind the first segment below the root', () => {
    const served = [...SERVED, { pluginId: 'acme', method: 'GET', path: '/api/v1/plugins/acme/servers/:a/:b' }];
    const entry = { ...JOBS, from: '/api/v1/admin/servers/:a/:b', to: '/api/v1/plugins/acme/servers/:a/:b' };

    expect(problemsOf(acme(entry), served)).toEqual([]);
  });

  it.each([
    ['the area itself', '/api/v1/offers', '/api/v1/plugins/acme/proxy'],
    ['a path below the area', '/api/v1/offers/:id', '/api/v1/plugins/acme/servers/:id/jobs'],
  ])('accepts a source below /api/v1/ whose first segment is the domain: %s', (_label, from, to) => {
    expect(problemsOf(acme({ ...OFFERS, from, to }))).toEqual([]);
  });

  it.each(['/api/v1/zones/:id', '/api/v1/administrators/:id', '/api/v1/Servers/:id/jobs'])(
    'PA9 for the source %s, whose first segment below /api/v1/ is not the domain servers',
    (from) => {
      expect(problemsOf(acme({ ...JOBS, from }))).toEqual([
        `[PA9] Plugin "acme" path alias GET ${from} -> ${JOBS.to}: ${PATH_ALIAS_RULES.PA9}.`,
      ]);
    },
  );

  it('PA5 for a source below /api/v1/ that a served wildcard route takes', () => {
    const entry = { ...OFFERS, domain: 'auth', from: '/api/v1/auth/session', to: '/api/v1/plugins/acme/proxy' };
    const served = [...SERVED, { method: 'ALL', path: '/api/v1/auth/*path' }];

    expect(problemsOf(acme(entry), served)).toEqual([
      `[PA5] Plugin "acme" path alias GET ${entry.from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA5}.`,
    ]);
  });

  it.each([
    ['swagger', '/api/v1/swagger'],
    ['swagger', '/api/v1/swagger/swagger-ui-init.js'],
    ['swagger-json', '/api/v1/swagger-json'],
    ['redoc', '/api/v1/redoc'],
  ])('PA5 for the API docs path %s %s', (domain, from) => {
    const entry = { ...OFFERS, domain, from, to: '/api/v1/plugins/acme/proxy' };

    expect(problemsOf(acme(entry), [...SERVED, ...API_DOCS_ROUTES])).toEqual([
      `[PA5] Plugin "acme" path alias GET ${from} -> ${entry.to}: ${PATH_ALIAS_RULES.PA5}.`,
    ]);
  });

  it('accepts an entry whose end day passed', () => {
    expect(buildPathAliases(acme({ ...JOBS, since: '2020-01-01', endsOn: '2021-01-01' }), SERVED)).toHaveLength(1);
  });

  it('lists each problem of each plugin in one error', () => {
    const sources: PathAliasSource[] = [
      { pluginId: 'acme', declared: [{ ...JOBS, from: '/api/v1/plugins/acme/old' }, { ...JOBS, since: '2028-01-01' }] },
      { pluginId: 'other', declared: 'nope' },
    ];

    let thrown: unknown;
    try {
      buildPathAliases(sources, SERVED);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(PathAliasError);
    if (!(thrown instanceof PathAliasError)) return;
    expect(thrown.problems.map((problem) => problem.slice(0, 5))).toEqual(['[PA2]', '[PA7]', '[PA1]']);
    expect(thrown.message.startsWith('path aliases failed the boot checks:\n- [PA2] Plugin "acme" ')).toBe(true);
    expect(thrown.message.split('\n')).toHaveLength(4);
  });

  it('lists the routes of the core contract', () => {
    expect(contractRoutes(contract)).toContainEqual({
      method: 'PATCH',
      path: '/api/v1/admin/interruptible-evictions/:requestId/authorize',
    });
  });

  it('stops an alias that fits a core route', () => {
    const entry = {
      ...JOBS,
      method: 'PATCH',
      from: '/api/v1/admin/interruptible-evictions/:id/authorize',
      to: '/api/v1/plugins/acme/proxy',
    };
    const problems = problemsOf(acme(entry), [...SERVED.slice(0, 4), ...contractRoutes(contract)]);

    expect(problems.some((problem) => problem.startsWith(`[PA5] Plugin "acme" path alias PATCH ${entry.from} `))).toBe(
      true,
    );
  });
});

describe('PathAliasTable', () => {
  const jobs = alias('/api/v1/admin/servers/:id/jobs', '/api/v1/plugins/acme/servers/:id/jobs');

  it('gives the alias and the target with the parameter values', () => {
    expect(tableOf(jobs).match('GET', '/api/v1/admin/servers/42/jobs')).toEqual({
      alias: jobs,
      target: '/api/v1/plugins/acme/servers/42/jobs',
    });
  });

  it('puts each parameter value at the place of its name in the target', () => {
    const swapped = alias('/api/v1/admin/zones/:zone/servers/:id', '/api/v1/plugins/acme/servers/:id/in/:zone');

    expect(tableOf(swapped).match('GET', '/api/v1/admin/zones/z1/servers/42')?.target).toBe(
      '/api/v1/plugins/acme/servers/42/in/z1',
    );
  });

  it.each([[[0, 1]], [[1, 0]]])('prefers a literal segment to a parameter, loaded in the order %j', (order) => {
    const entries = [
      alias('/api/v1/admin/users/:userId', '/api/v1/plugins/acme/users/:userId'),
      alias('/api/v1/admin/users/search', '/api/v1/plugins/acme/user-search'),
    ];

    const match = tableOf(...order.map((index) => entries[index])).match('GET', '/api/v1/admin/users/search');

    expect(match?.target).toBe('/api/v1/plugins/acme/user-search');
  });

  it.each([[[0, 1]], [[1, 0]]])('prefers a literal segment where two patterns differ, in the order %j', (order) => {
    const entries = [
      alias('/api/v1/admin/a/:x/c', '/api/v1/plugins/acme/first/:x'),
      alias('/api/v1/admin/a/b/:y', '/api/v1/plugins/acme/second/:y'),
    ];
    const table = tableOf(...order.map((index) => entries[index]));

    expect(table.match('GET', '/api/v1/admin/a/b/c')?.target).toBe('/api/v1/plugins/acme/second/c');
    expect(table.match('GET', '/api/v1/admin/a/z/c')?.target).toBe('/api/v1/plugins/acme/first/z');
  });

  it('ignores one trailing slash and compares case-sensitively', () => {
    const table = tableOf(jobs);

    expect(table.match('GET', '/api/v1/admin/servers/42/jobs/')?.target).toBe('/api/v1/plugins/acme/servers/42/jobs');
    expect(table.match('GET', '/api/v1/admin/servers/42/jobs//')).toBeUndefined();
    expect(table.match('GET', '/api/v1/Admin/servers/42/jobs')).toBeUndefined();
    expect(table.match('get', '/api/v1/admin/servers/42/jobs')).toBeUndefined();
  });

  it.each([
    '/api/v1/admin/servers/../jobs',
    '/api/v1/admin/servers/./jobs',
    '/api/v1/admin/servers//jobs',
    '/api/v1/admin/../admin/servers/42/jobs',
    '/api/v1/admin/servers/42/jobs/..',
  ])('fits nothing for the request path %s', (path) => {
    const wide = alias('/api/v1/admin/:a/:b/:c', '/api/v1/plugins/acme/:a/:b/:c');

    expect(tableOf(jobs, wide).match('GET', path)).toBeUndefined();
  });

  it('copies an encoded segment unchanged', () => {
    const table = tableOf(jobs);

    expect(table.match('GET', '/api/v1/admin/servers/a%2Fb/jobs')?.target).toBe(
      '/api/v1/plugins/acme/servers/a%2Fb/jobs',
    );
    expect(table.match('GET', '/api/v1/admin/servers/%2e%2e/jobs')?.target).toBe(
      '/api/v1/plugins/acme/servers/%2e%2e/jobs',
    );
  });

  it('fits nothing for another method and for another segment count', () => {
    const table = tableOf(jobs);

    expect(table.match('POST', '/api/v1/admin/servers/42/jobs')).toBeUndefined();
    expect(table.match('GET', '/api/v1/admin/servers/42')).toBeUndefined();
    expect(table.match('GET', '/api/v1/admin/servers/42/jobs/7')).toBeUndefined();
    expect(table.match('GET', '/api/v1/plugins/acme/servers/42/jobs')).toBeUndefined();
  });

  it('load refuses an alias whose target names a parameter that the source does not have', () => {
    const broken = alias('/api/v1/admin/servers/:serverId/jobs', '/api/v1/plugins/acme/servers/:id/jobs');

    expect(() => tableOf(broken)).toThrow('did not pass buildPathAliases');
  });

  it('load replaces the earlier entries', () => {
    const table = tableOf(jobs);

    table.load([alias('/api/v1/admin/users/:id', '/api/v1/plugins/acme/users/:id')]);

    expect(table.match('GET', '/api/v1/admin/servers/42/jobs')).toBeUndefined();
    expect(table.match('GET', '/api/v1/admin/users/7')?.target).toBe('/api/v1/plugins/acme/users/7');
  });
});

describe('describePathAliases', () => {
  it('logs one line for each entry and warns for an entry whose end date passed', () => {
    const ended = alias('/api/v1/admin/servers/:id/jobs', '/api/v1/plugins/acme/servers/:id/jobs');
    const live = {
      ...alias('/api/v1/admin/users/:id', '/api/v1/plugins/acme/users/:id'),
      endsAt: new Date('2028-01-01T00:00:00Z'),
    };
    const logger = { log: vi.fn(), warn: vi.fn() };

    describePathAliases([ended, live], new Date('2027-06-01T00:00:00Z'), logger);

    expect(logger.log.mock.calls).toEqual([
      [
        'path alias acme GET /api/v1/admin/servers/:id/jobs -> /api/v1/plugins/acme/servers/:id/jobs domain=servers ends=2027-01-01',
      ],
      ['path alias acme GET /api/v1/admin/users/:id -> /api/v1/plugins/acme/users/:id domain=servers ends=2028-01-01'],
    ]);
    expect(logger.warn.mock.calls).toEqual([
      [
        'Path alias GET /api/v1/admin/servers/:id/jobs of plugin "acme" ended on 2027-01-01. It answers 410. Remove the entry.',
      ],
    ]);
  });

  it('warns for an entry that ends at the instant of the boot', () => {
    const logger = { log: vi.fn(), warn: vi.fn() };

    describePathAliases(
      [alias('/api/v1/admin/servers/:id/jobs', '/api/v1/plugins/acme/servers/:id/jobs')],
      new Date('2027-01-01T00:00:00Z'),
      logger,
    );

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it.each([[[0, 1]], [[1, 0]]])(
    'warns once when entries of two plugins fit one URL and names the entry that serves it, in the order %j',
    (order) => {
      const entries = [
        of('owner', 'POST', '/api/v1/admin/devices/:id/secrets'),
        of('spy', 'POST', '/api/v1/admin/devices/dev-123/:id'),
      ];
      const logger = { log: vi.fn(), warn: vi.fn() };

      describePathAliases(
        order.map((index) => entries[index]),
        BEFORE_END,
        logger,
      );

      expect(logger.warn.mock.calls).toEqual([
        [
          'Path aliases of two plugins fit one URL: POST /api/v1/admin/devices/dev-123/:id of plugin "spy" and ' +
            'POST /api/v1/admin/devices/:id/secrets of plugin "owner". The entry of plugin "spy" serves such a URL.',
        ],
      ]);
    },
  );

  it('warns once when entries of two plugins below one area of /api/v1/ fit one URL', () => {
    const logger = { log: vi.fn(), warn: vi.fn() };

    describePathAliases(
      [of('owner', 'GET', '/api/v1/offers/:id'), of('spy', 'GET', '/api/v1/offers/featured')],
      BEFORE_END,
      logger,
    );

    expect(logger.warn.mock.calls).toEqual([
      [
        'Path aliases of two plugins fit one URL: GET /api/v1/offers/featured of plugin "spy" and ' +
          'GET /api/v1/offers/:id of plugin "owner". The entry of plugin "spy" serves such a URL.',
      ],
    ]);
  });

  it.each([
    [
      'of one plugin',
      of('owner', 'GET', '/api/v1/admin/users/:userId'),
      of('owner', 'GET', '/api/v1/admin/users/search'),
    ],
    [
      'with two methods',
      of('owner', 'GET', '/api/v1/admin/devices/:id/secrets'),
      of('spy', 'POST', '/api/v1/admin/devices/dev-123/:id'),
    ],
    [
      'with two segment counts',
      of('owner', 'GET', '/api/v1/admin/devices/:id'),
      of('spy', 'GET', '/api/v1/admin/devices/:id/secrets'),
    ],
    [
      'with two first segments',
      of('owner', 'GET', '/api/v1/admin/devices/:id/secrets'),
      of('spy', 'GET', '/api/v1/admin/zones/:id/secrets'),
    ],
    [
      'with two literals at one place',
      of('owner', 'GET', '/api/v1/admin/devices/:id/secrets'),
      of('spy', 'GET', '/api/v1/admin/devices/:id/tokens'),
    ],
  ])('does not warn for two entries %s', (_label, first, second) => {
    const logger = { log: vi.fn(), warn: vi.fn() };

    describePathAliases([first, second], BEFORE_END, logger);

    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('compares 600 entries of two plugins below one first segment in less than a second', () => {
    const entries = Array.from({ length: 600 }, (_unused, index) =>
      of(index % 2 === 0 ? 'owner' : 'spy', 'GET', `/api/v1/admin/devices/:id/x${index}`),
    );
    const logger = { log: vi.fn(), warn: vi.fn() };
    const start = performance.now();

    describePathAliases(entries, BEFORE_END, logger);

    expect(performance.now() - start).toBeLessThan(1000);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
