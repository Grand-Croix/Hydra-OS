// proves shareScopedModules lets a module nested under a plugin root resolve the per-plugin tokens, extends only
// the modules whose injectables ask for one, adds nothing on a second call, and leaves shared and global classes alone.
import { PLUGIN_REDIS_CLIENT, PLUGIN_SCHEMA_DB } from '@hydrahost/plugin-sdk';
import { Global, Inject, Injectable, Module, type DynamicModule } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { shareScopedModules } from '../scoped-module-imports';

const schemaDb = { marker: 'schema-db' };
const redis = { marker: 'redis' };

class StubDbModule {}
class StubRedisModule {}
const stubDbModule: DynamicModule = {
  module: StubDbModule,
  providers: [{ provide: PLUGIN_SCHEMA_DB, useValue: schemaDb }],
  exports: [PLUGIN_SCHEMA_DB],
};
const stubRedisModule: DynamicModule = {
  module: StubRedisModule,
  providers: [{ provide: PLUGIN_REDIS_CLIENT, useValue: redis }],
  exports: [PLUGIN_REDIS_CLIENT],
};

@Injectable()
class NestedService {
  constructor(
    @Inject(PLUGIN_SCHEMA_DB) readonly db: unknown,
    @Inject(PLUGIN_REDIS_CLIENT) readonly redis: unknown,
  ) {}
}

@Injectable()
class PlainService {}

@Module({ providers: [NestedService], exports: [NestedService] })
class LeafModule {}

@Module({ imports: [LeafModule], exports: [LeafModule] })
class MiddleModule {}

@Module({ providers: [PlainService], exports: [PlainService] })
class SharedThirdPartyModule {}

@Global()
@Module({ providers: [{ provide: 'global-db', useFactory: (db: unknown) => db, inject: [PLUGIN_SCHEMA_DB] }] })
class GlobalModule {}

class UntouchedModule {}
const untouchedDynamic: DynamicModule = { module: UntouchedModule, imports: [] };

@Module({ imports: [MiddleModule, LeafModule, SharedThirdPartyModule, untouchedDynamic] })
class RootModule {}

@Module({ imports: [SharedThirdPartyModule] })
class OtherRootModule {}

@Module({ imports: [GlobalModule] })
class GlobalRootModule {}

function importsOf(moduleClass: object): unknown[] {
  const imports: unknown = Reflect.getMetadata(MODULE_METADATA.IMPORTS, moduleClass);
  return Array.isArray(imports) ? imports : [];
}

describe('shareScopedModules', () => {
  it('lets a nested module resolve the scoped tokens', async () => {
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);

    const ref = await Test.createTestingModule({
      imports: [{ module: RootModule, imports: [stubDbModule, stubRedisModule] }],
    }).compile();

    const service = ref.get(NestedService, { strict: false });
    expect(service.db).toBe(schemaDb);
    expect(service.redis).toBe(redis);
    await ref.close();
  });

  it('appends the scoped modules to the module whose constructor injects a scoped token', () => {
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);

    expect(importsOf(LeafModule)).toEqual([stubDbModule, stubRedisModule]);
  });

  it('leaves a nested module that injects no scoped token byte-for-byte alone', () => {
    const middleBefore = Reflect.getMetadata(MODULE_METADATA.IMPORTS, MiddleModule);
    const sharedBefore = Reflect.getMetadata(MODULE_METADATA.IMPORTS, SharedThirdPartyModule);
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);

    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, MiddleModule)).toBe(middleBefore);
    expect(importsOf(MiddleModule)).toEqual([LeafModule]);
    expect(Reflect.getMetadata(MODULE_METADATA.IMPORTS, SharedThirdPartyModule)).toBe(sharedBefore);
    expect(importsOf(SharedThirdPartyModule)).toEqual([]);
  });

  it('leaves a class imported by two plugin roots untouched by both', () => {
    const otherDb: DynamicModule = { module: class OtherDbModule {}, providers: [], exports: [] };
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);
    shareScopedModules(OtherRootModule, [otherDb]);

    expect(importsOf(SharedThirdPartyModule)).toEqual([]);
    expect(importsOf(OtherRootModule)).toEqual([SharedThirdPartyModule]);
  });

  it('never extends a global module even when it injects a scoped token', () => {
    shareScopedModules(GlobalRootModule, [stubDbModule, stubRedisModule]);

    expect(importsOf(GlobalModule)).toEqual([]);
  });

  it('adds no duplicate on a second call', () => {
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);
    const before = importsOf(LeafModule);
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);

    expect(importsOf(LeafModule)).toEqual(before);
    expect(importsOf(LeafModule).filter((mod) => mod === stubDbModule)).toHaveLength(1);
  });

  it('leaves a dynamic module entry untouched', () => {
    shareScopedModules(RootModule, [stubDbModule, stubRedisModule]);

    expect(untouchedDynamic.imports).toEqual([]);
    expect(importsOf(UntouchedModule)).toEqual([]);
    expect(importsOf(RootModule)).toEqual([MiddleModule, LeafModule, SharedThirdPartyModule, untouchedDynamic]);
  });
});
