import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

describe('main.ts plugin migration order', () => {
  const source = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8');

  it('imports the hub module builder after telemetry init', () => {
    const telemetryIndex = source.search(/^import .*'\.\/telemetry\/init';?$/m);
    const builderImportIndex = source.search(/^import .*from '\.\/hub-module';?$/m);

    expect(telemetryIndex).toBeGreaterThanOrEqual(0);
    expect(builderImportIndex).toBeGreaterThan(telemetryIndex);
  });

  it('composes the hub module, which checks bindings and migrates, before NestFactory creates the hub app', () => {
    const composeIndex = source.indexOf('await composeHubModule({ applyPluginMigrations: true });');
    const createIndex = source.indexOf('await NestFactory.create<');

    expect(composeIndex).toBeGreaterThanOrEqual(0);
    expect(createIndex).toBeGreaterThan(composeIndex);
    expect(source).not.toContain('applyEnabledPluginMigrations(');
    expect(source).not.toContain('assertContractBindings(');
  });

  it('prints only the message of a contract binding error', () => {
    expect(source).toContain(
      'error instanceof ContractBindingError || error instanceof CapabilityGrantError ? error.message : error,',
    );
  });
});

describe('main.ts plugin documents', () => {
  const source = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8');

  it('collects the plugin documents before it composes the hub module', () => {
    const collectIndex = source.indexOf('const documents = collectPluginDocuments(pluginsConfig, {');
    const composeIndex = source.indexOf('await composeHubModule({ applyPluginMigrations: true });');

    expect(collectIndex).toBeGreaterThanOrEqual(0);
    expect(composeIndex).toBeGreaterThan(collectIndex);
  });

  it('serves the plugin documents before it blocks unsupported methods', () => {
    const applyIndex = source.indexOf('applyPluginDocuments(app, documents);');
    const blockIndex = source.indexOf('app.use(blockUnsupportedMethods);');

    expect(applyIndex).toBeGreaterThanOrEqual(0);
    expect(blockIndex).toBeGreaterThan(applyIndex);
  });

  it('imports no plugin package', () => {
    expect(source).not.toMatch(/from '@hydrahost\/plugin-(?!sdk')/);
  });
});

describe('main.ts path aliases', () => {
  const source = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8');

  it('rewrites path aliases after the plugin documents and before it blocks unsupported methods', () => {
    const aliasIndex = source.indexOf('applyPathAliases(app, hubPathAliasTable);');
    const documentsIndex = source.indexOf('applyPluginDocuments(app, documents);');
    const blockIndex = source.indexOf('app.use(blockUnsupportedMethods);');

    expect(aliasIndex).toBeGreaterThanOrEqual(0);
    expect(aliasIndex).toBeGreaterThan(documentsIndex);
    expect(aliasIndex).toBeLessThan(blockIndex);
  });
});

describe('main.ts boot seeds', () => {
  const source = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8');

  it('runs the seed list once, after the shutdown hooks and before the listener', () => {
    const shutdownIndex = source.indexOf('enableGracefulShutdown(app);');
    const seedsIndex = source.indexOf('await runBootSeeds(app);');
    const listenIndex = source.indexOf('await app.listen(port);');

    expect(shutdownIndex).toBeGreaterThanOrEqual(0);
    expect(seedsIndex).toBeGreaterThan(shutdownIndex);
    expect(listenIndex).toBeGreaterThan(seedsIndex);
    expect(source.split('await runBootSeeds(app);')).toHaveLength(2);
  });

  it('imports no seeder module', () => {
    expect(source).not.toMatch(/from '\.\/common\/bootstrap\/(seed-|operator-bootstrap)/);
  });
});

describe('main.ts staff hostname', () => {
  const source = readFileSync(join(__dirname, '..', 'main.ts'), 'utf8');

  it('checks the staff hostname setting before it composes the hub module', () => {
    const resolveIndex = source.indexOf('const staffHost = resolveStaffHost(process.env);');
    const composeIndex = source.indexOf('await composeHubModule({ applyPluginMigrations: true });');

    expect(resolveIndex).toBeGreaterThanOrEqual(0);
    expect(composeIndex).toBeGreaterThan(resolveIndex);
  });

  it('installs the origin guard after helmet and before the plugin documents', () => {
    const helmetIndex = source.indexOf('helmet({');
    const guardIndex = source.indexOf('app.use(staffHostOriginGuard(staffHost));');
    const documentsIndex = source.indexOf('applyPluginDocuments(app, documents);');

    expect(helmetIndex).toBeGreaterThanOrEqual(0);
    expect(guardIndex).toBeGreaterThan(helmetIndex);
    expect(documentsIndex).toBeGreaterThan(guardIndex);
  });

  it('installs the origin guard before each body parser', () => {
    const guardIndex = source.indexOf('app.use(staffHostOriginGuard(staffHost));');
    const firstParserIndex = source.indexOf('express.json(');

    expect(guardIndex).toBeGreaterThanOrEqual(0);
    expect(firstParserIndex).toBeGreaterThan(guardIndex);
  });

  it('gives the content policy the granted staff sources and the staff host', () => {
    const start = source.indexOf('applyContentSecurityPolicy(app, {');
    const call = source.slice(start, source.indexOf('});', start));

    expect(start).toBeGreaterThanOrEqual(0);
    expect(call).toContain('staffCapabilities: pluginCapabilities,');
    expect(call).toMatch(/^\s+staffHost,$/m);
  });

  it('gives enableCors the delegate', () => {
    expect(source).toContain(
      "app.enableCors(hubCorsDelegate({ staffHost, customerOrigin: baseUrl || 'http://localhost:5173' }));",
    );
  });
});
