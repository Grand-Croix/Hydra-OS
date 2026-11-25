// The nested route helpers of @hydrahost/plugin-sdk/router: path params, table entries and typed link targets.
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import type { PluginLinkPath, PluginPathParams } from '../plugin-route';
import { createPluginLinks, createPluginRoutes } from '../router';

const { definePluginRoute, lazyPluginRoute, defineRoutes } = createPluginRoutes('acme');

const itemRoute = definePluginRoute('/a/$id')({ staticData: { breadcrumb: 'A' } });
const listRoute = definePluginRoute('/a/')({});
const routes = defineRoutes([itemRoute, listRoute]);
const links = createPluginLinks<PluginLinkPath<typeof routes>>('acme');

describe('PluginPathParams', () => {
  it('gives one string for each $name and an optional _splat', () => {
    expectTypeOf<PluginPathParams<'/asns/$asnId/rule/$ruleId'>>().toEqualTypeOf<{ asnId: string; ruleId: string }>();
    expectTypeOf<PluginPathParams<'/files/$'>>().toEqualTypeOf<{ _splat: string | undefined }>();
    expectTypeOf<keyof PluginPathParams<'/asns'>>().toEqualTypeOf<never>();
  });
});

describe('createPluginRoutes', () => {
  it('definePluginRoute keeps the path, the plugin id and the options', () => {
    expect(itemRoute).toMatchObject({
      kind: 'route',
      pluginId: 'acme',
      path: '/a/$id',
      options: { staticData: { breadcrumb: 'A' } },
    });
    expectTypeOf(itemRoute.useParams).returns.toEqualTypeOf<{ id: string }>();
  });

  it('lazyPluginRoute holds the eager options and does not call load', () => {
    const load = vi.fn(async () => ({ Route: definePluginRoute('/b')({}) }));

    const lazy = lazyPluginRoute('/b', load, { requiredPermission: { resource: 'billing', action: 'read' } });

    expect(lazy).toMatchObject({
      kind: 'lazy',
      pluginId: 'acme',
      path: '/b',
      eager: { requiredPermission: { resource: 'billing', action: 'read' } },
    });
    expect(load).toHaveBeenCalledTimes(0);
  });

  it('defineRoutes returns the table it takes', () => {
    expect(routes).toEqual([itemRoute, listRoute]);
    expectTypeOf<PluginLinkPath<typeof routes>>().toEqualTypeOf<'/a/$id' | '/a'>();
  });
});

describe('createPluginLinks', () => {
  it('pluginHref joins the mount and the path', () => {
    expect(links.pluginHref('/a/1')).toBe('/plugins/acme/a/1');
    expect(createPluginLinks<'/'>('acme').pluginHref('/')).toBe('/plugins/acme');
  });

  it('Link gives the router link the absolute target of a declared path', () => {
    expect(links.Link({ to: '/a/$id', params: { id: '1' }, className: 'crumb' })).toMatchObject({
      props: { to: '/plugins/acme/a/$id', params: { id: '1' }, className: 'crumb' },
    });
    expect(links.Link({ to: '/a' })).toMatchObject({ props: { to: '/plugins/acme/a' } });
  });

  it('redirect carries the absolute target of a declared path', () => {
    expect(links.redirect({ to: '/a/$id', params: { id: '1' } })).toMatchObject({
      options: { to: '/plugins/acme/a/$id', params: { id: '1' } },
    });
  });

  it('rejects a target that the table does not declare', () => {
    function typeChecks() {
      links.Link({ to: '/a/$id', params: { id: '1' } });
      links.Link({ to: '/a' });
      // @ts-expect-error the plugin declares no such route
      links.Link({ to: '/a/$id/nope', params: { id: '1' } });
      // @ts-expect-error the param name is wrong
      links.Link({ to: '/a/$id', params: { key: '1' } });
      // @ts-expect-error the param is missing
      links.Link({ to: '/a/$id' });
      // @ts-expect-error the plugin declares no such route
      links.redirect({ to: '/b/$id/nope', params: { id: '1' } });
    }

    expect(typeChecks).toBeTypeOf('function');
  });
});
