import 'reflect-metadata';

import { PLUGIN_REQUEST_CONTEXT, type PluginOperatorPolicy, type PluginRequestContext } from '@hydrahost/plugin-sdk';
import { PLUGIN_OPERATOR_ADMIN_ORG, PluginOperatorGuard } from '@hydrahost/plugin-sdk/nest';
import { createTestRequestContext } from '@hydrahost/plugin-sdk/testing';
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA, MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import type { RedisCloudZoneAclConfig } from '../../schemas';
import { REDISCLOUD_OPERATOR_ADMIN_ORG_PROVIDER, RedisCloudZoneAclModule } from '../rediscloud-zone-acl.module';
import { ZoneAclProvisionerService } from '../zone-acl-provisioner.service';
import { ZoneAclReconcileController } from '../zone-acl-reconcile.controller';
import { ZoneAclReconciler } from '../zone-acl-reconciler.service';
import { ZoneAclRunService } from '../zone-acl-run.service';

const OPERATOR_ORG = '11111111-1111-4111-8111-111111111111';
const TENANT_ORG = '22222222-2222-4222-8222-222222222222';
const ADMIN_ORG = '77777777-7777-4777-8777-777777777777';
const ZONE = '33333333-3333-4333-8333-333333333333';

const ALL_ACTIONS = ['reconcile', 'reveal-credential', 'status', 'list-zones', 'provision', 'cancel'];

interface Caller {
  organizationId: string;
  isInstanceOperator: boolean;
}

const INSTANCE_OPERATOR: Caller = { organizationId: OPERATOR_ORG, isInstanceOperator: true };
const ADMIN_ORG_MEMBER: Caller = { organizationId: ADMIN_ORG, isInstanceOperator: false };
const TENANT: Caller = { organizationId: TENANT_ORG, isInstanceOperator: false };

function makeCtx(caller: Caller, actions: string[]): PluginRequestContext {
  const refuse = () => {
    throw new ForbiddenException('This action is restricted to the instance operator');
  };
  return createTestRequestContext({
    userId: 'op-1',
    email: 'op@brokkr.local',
    firstName: 'Op',
    lastName: 'Erator',
    organizationId: caller.organizationId,
    role: 'Owner',
    isInstanceOperator: caller.isInstanceOperator,
    requirePermission: vi.fn((resource: string, action: string) => {
      if (resource !== 'rediscloud' || !actions.includes(action)) {
        throw new ForbiddenException(`Missing permission: ${resource}:${action}`);
      }
    }),
    requireInstanceOperator: vi.fn(() => {
      if (!caller.isInstanceOperator) refuse();
    }),
    requireOperator: vi.fn((policy?: PluginOperatorPolicy) => {
      if (caller.isInstanceOperator) return;
      const adminOrganizationId = policy?.adminOrganizationId ?? '';
      if (adminOrganizationId !== '' && caller.organizationId === adminOrganizationId) return;
      refuse();
    }),
  });
}

function makeMocks() {
  return {
    reconciler: {
      reconcile: vi.fn().mockResolvedValue({ createdZoneIds: [], deactivatedZoneIds: [], errors: [] }),
    },
    provisioner: { fetchCredential: vi.fn().mockResolvedValue({ zoneId: ZONE }) },
    runService: {
      status: vi.fn().mockResolvedValue({}),
      listZones: vi.fn().mockResolvedValue({ zones: [] }),
      startZone: vi.fn().mockResolvedValue({ run: {} }),
      cancel: vi.fn().mockResolvedValue({ message: 'ok' }),
    },
  };
}

type Mocks = ReturnType<typeof makeMocks>;

async function build(mocks: Mocks, ctx: PluginRequestContext, adminOrganizationId = ADMIN_ORG) {
  const moduleRef = await Test.createTestingModule({
    controllers: [ZoneAclReconcileController],
    providers: [
      { provide: ZoneAclReconciler, useValue: mocks.reconciler },
      { provide: ZoneAclProvisionerService, useValue: mocks.provisioner },
      { provide: ZoneAclRunService, useValue: mocks.runService },
      { provide: PLUGIN_REQUEST_CONTEXT, useValue: ctx },
      { provide: PLUGIN_OPERATOR_ADMIN_ORG, useValue: adminOrganizationId },
    ],
  }).compile();
  return moduleRef.get(ZoneAclReconcileController);
}

interface Route {
  route: string;
  action: string;
  call: (controller: ZoneAclReconcileController) => Promise<unknown>;
  service: (mocks: Mocks) => ReturnType<typeof vi.fn>;
}

const RECONCILE_ROUTE: Route = {
  route: 'reconcile',
  action: 'reconcile',
  call: async (controller) => controller.reconcile()({ body: {}, headers: {} }),
  service: (mocks) => mocks.reconciler.reconcile,
};

const ADMIN_ROUTES: Route[] = [
  RECONCILE_ROUTE,
  {
    route: 'status',
    action: 'status',
    call: async (controller) => controller.status()({ headers: {} }),
    service: (mocks) => mocks.runService.status,
  },
  {
    route: 'zones',
    action: 'list-zones',
    call: async (controller) => controller.zones()({ headers: {} }),
    service: (mocks) => mocks.runService.listZones,
  },
  {
    route: 'provision',
    action: 'provision',
    call: async (controller) => controller.provision()({ params: { zoneId: ZONE }, body: {}, headers: {} }),
    service: (mocks) => mocks.runService.startZone,
  },
  {
    route: 'cancel',
    action: 'cancel',
    call: async (controller) => controller.cancel()({ body: {}, headers: {} }),
    service: (mocks) => mocks.runService.cancel,
  },
];

const CREDENTIAL_ROUTE: Route = {
  route: 'credential',
  action: 'reveal-credential',
  call: async (controller) => controller.credential()({ params: { zoneId: ZONE }, headers: {} }),
  service: (mocks) => mocks.provisioner.fetchCredential,
};

const ROUTES: Route[] = [...ADMIN_ROUTES, CREDENTIAL_ROUTE];

const OPERATORS: Array<[string, Caller]> = [
  ['the instance operator', INSTANCE_OPERATOR],
  ['a member of the admin organization on a hub where no organization is an instance operator', ADMIN_ORG_MEMBER],
];

describe('ZoneAclReconcileController', () => {
  it('guards every route with the plugin operator guard, which the module provides', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, ZoneAclReconcileController)).toEqual([PluginOperatorGuard]);
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, RedisCloudZoneAclModule)).toContain(PluginOperatorGuard);
  });

  it('binds the guard and the routes to the configured admin organization', () => {
    const config: RedisCloudZoneAclConfig = {
      apiKey: 'key',
      apiSecret: 'secret',
      apiBaseUrl: 'https://redis.example.com/v1',
      subscriptionName: 'subscription',
      databaseName: 'database',
      kek: 'a'.repeat(64),
      mode: 'apply',
      adminOrganizationId: ADMIN_ORG,
    };

    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, RedisCloudZoneAclModule)).toContain(
      REDISCLOUD_OPERATOR_ADMIN_ORG_PROVIDER,
    );
    expect(REDISCLOUD_OPERATOR_ADMIN_ORG_PROVIDER.provide).toBe(PLUGIN_OPERATOR_ADMIN_ORG);
    expect(REDISCLOUD_OPERATOR_ADMIN_ORG_PROVIDER.useFactory(config)).toBe(ADMIN_ORG);
  });

  it('covers every route of the contract', () => {
    const handlers = Object.getOwnPropertyNames(ZoneAclReconcileController.prototype).filter(
      (name) => name !== 'constructor' && name !== 'authorize',
    );

    expect(ROUTES.map((route) => route.route).sort()).toEqual(handlers.sort());
  });

  describe('a tenant organization', () => {
    it('is refused by the operator guard', () => {
      const guard = new PluginOperatorGuard(makeCtx(TENANT, ALL_ACTIONS), ADMIN_ORG);

      expect(() => guard.canActivate()).toThrow(ForbiddenException);
    });

    it.each(ROUTES)(
      'gets 403 from $route, holding every rediscloud permission, and reaches no service',
      async (route) => {
        const mocks = makeMocks();

        await expect(route.call(await build(mocks, makeCtx(TENANT, ALL_ACTIONS)))).rejects.toThrow(
          'This action is restricted to the instance operator',
        );
        expect(route.service(mocks)).not.toHaveBeenCalled();
      },
    );
  });

  describe.each(OPERATORS)('%s', (_name, caller) => {
    it('passes the operator guard', () => {
      const guard = new PluginOperatorGuard(makeCtx(caller, []), ADMIN_ORG);

      expect(guard.canActivate()).toBe(true);
    });

    it.each(ADMIN_ROUTES)('reaches the service behind $route with the $action permission', async (route) => {
      const mocks = makeMocks();
      const ctx = makeCtx(caller, [route.action]);

      await route.call(await build(mocks, ctx));

      expect(ctx.requirePermission).toHaveBeenCalledWith('rediscloud', route.action);
      expect(route.service(mocks)).toHaveBeenCalledTimes(1);
    });

    it.each(ADMIN_ROUTES)('is refused by $route without the $action permission', async (route) => {
      const mocks = makeMocks();
      const others = ALL_ACTIONS.filter((action) => action !== route.action);

      await expect(route.call(await build(mocks, makeCtx(caller, others)))).rejects.toThrow('Missing permission');
      expect(route.service(mocks)).not.toHaveBeenCalled();
    });
  });

  describe('the credential reveal', () => {
    it('is served to the instance operator holding the permission', async () => {
      const mocks = makeMocks();

      await CREDENTIAL_ROUTE.call(await build(mocks, makeCtx(INSTANCE_OPERATOR, ['reveal-credential'])));

      expect(mocks.provisioner.fetchCredential).toHaveBeenCalledWith(ZONE);
    });

    it('is refused to the admin organization, even holding the permission', async () => {
      const mocks = makeMocks();

      await expect(
        CREDENTIAL_ROUTE.call(await build(mocks, makeCtx(ADMIN_ORG_MEMBER, ['reveal-credential']))),
      ).rejects.toThrow('This action is restricted to the instance operator');
      expect(mocks.provisioner.fetchCredential).not.toHaveBeenCalled();
    });
  });

  it('grants the admin organization only when one is configured', async () => {
    const mocks = makeMocks();

    await expect(RECONCILE_ROUTE.call(await build(mocks, makeCtx(ADMIN_ORG_MEMBER, ALL_ACTIONS), ''))).rejects.toThrow(
      ForbiddenException,
    );
    expect(mocks.reconciler.reconcile).not.toHaveBeenCalled();
  });
});
