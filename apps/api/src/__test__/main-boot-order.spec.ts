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
    expect(source).toContain('console.error(error instanceof ContractBindingError ? error.message : error);');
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
