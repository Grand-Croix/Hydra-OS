import { describe, expect, it } from 'vitest';

import {
  BridgePluginSagaStepError,
  ZoneControllerPluginSagaStepError,
  isPluginSagaName,
  parsePluginSagaName,
  pluginSagaName,
} from '../zctrl-sagas';

describe('plugin saga names', () => {
  it.each(['plugin:ufm:ib_partition_apply', 'plugin:demo:echo', 'plugin:a1:b2'])('accepts %s', (name) => {
    expect(isPluginSagaName(name)).toBe(true);
  });

  it.each([
    'plugin:UFM:x',
    'plugin::x',
    'pluginufm:x',
    'plugin:ufm:',
    'plugin:ufm:Audit',
    'plugin:ufm:ib-partition',
    'plugin:ufm:a:b',
    'plugin:ufm_x:audit',
    ' plugin:ufm:audit',
    'provision',
    'network_scan',
    '',
  ])('rejects %j', (name) => {
    expect(isPluginSagaName(name)).toBe(false);
  });

  it('namespaces a local saga name under the plugin id', () => {
    expect(pluginSagaName('ufm', 'ib_partition_apply')).toBe('plugin:ufm:ib_partition_apply');
  });

  it.each([
    ['UFM', 'audit'],
    ['', 'audit'],
    ['u:fm', 'audit'],
    ['ufm', ''],
    ['ufm', 'ib-audit'],
    ['ufm', 'plugin:other:audit'],
  ])('refuses to namespace plugin %j saga %j', (pluginId, saga) => {
    expect(() => pluginSagaName(pluginId, saga)).toThrow();
  });

  it('parses a namespaced name back into its parts', () => {
    expect(parsePluginSagaName('plugin:demo:echo')).toEqual({
      pluginId: 'demo',
      saga: 'echo',
    });
  });

  it('parses a core saga name as null', () => {
    expect(parsePluginSagaName('provision')).toBeNull();
  });

  it('round-trips every name it builds', () => {
    const name = pluginSagaName('ufm', 'ib_partition_apply');
    expect(parsePluginSagaName(name)).toEqual({ pluginId: 'ufm', saga: 'ib_partition_apply' });
  });
});

describe('ZoneControllerPluginSagaStepError', () => {
  it('carries the step result the saga runner publishes with the failure', () => {
    const error = new ZoneControllerPluginSagaStepError('ufm_unreachable: no candidate answered', {
      error_code: 'ufm_unreachable',
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('ufm_unreachable: no candidate answered');
    expect(error.stepResult).toEqual({ error_code: 'ufm_unreachable' });
  });

  // a plugin built on the earlier SDK may compare error.name; the compatibility period keeps its value
  it('keeps the runtime name of the earlier SDK, also through the deprecated alias', () => {
    expect(new ZoneControllerPluginSagaStepError('x', {}).name).toBe('BridgePluginSagaStepError');
    expect(new BridgePluginSagaStepError('x', {}).name).toBe('BridgePluginSagaStepError');
    expect(new BridgePluginSagaStepError('x', {})).toBeInstanceOf(ZoneControllerPluginSagaStepError);
  });
});
