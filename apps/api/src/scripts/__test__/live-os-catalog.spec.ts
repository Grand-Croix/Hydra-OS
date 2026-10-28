import { describe, expect, it } from 'vitest';
import { keepSlugsFor, LIVE_OS_GROUP, liveOsManifestMismatch, manifestEntryToDbKind } from '../layers/live-os-catalog';

describe('live os catalog rules', () => {
  it('maps a liveOS component to LIVE and leaves the other kinds alone', () => {
    expect(manifestEntryToDbKind({ kind: 'component', group: 'liveOS' })).toBe('LIVE');
    expect(manifestEntryToDbKind({ kind: 'component', group: 'gpuDriver' })).toBe('COMPONENT');
    expect(manifestEntryToDbKind({ kind: 'base', group: 'baseOS' })).toBe('BASE');
    expect(manifestEntryToDbKind({ kind: 'legacy', group: 'legacy' })).toBe('LEGACY');
  });

  it('uses the values layer-forge publishes for the group', () => {
    expect(LIVE_OS_GROUP).toEqual({ slug: 'liveOS', name: 'Live OS Image', selectionType: 'MULTI_SELECT' });
  });

  it('keeps the live OS rows when a manifest omits them', () => {
    expect(keepSlugsFor(['ubuntu-2404'], ['brokkr-discovery'])).toEqual([
      'ubuntu-2404',
      'brokkr-discovery',
      'brokkr-live',
      'brokkr-live-light',
    ]);
  });

  it('names the live OS slugs the manifest and the hub disagree on', () => {
    expect(liveOsManifestMismatch(['brokkr-live', 'brokkr-live-light'])).toEqual({
      missingFromManifest: [],
      unknownToHub: [],
    });
    expect(liveOsManifestMismatch(['brokkr-live', 'brokkr-live-tiny'])).toEqual({
      missingFromManifest: ['brokkr-live-light'],
      unknownToHub: ['brokkr-live-tiny'],
    });
  });
});
