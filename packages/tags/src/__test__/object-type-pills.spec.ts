import { describe, expect, it, vi } from 'vitest';
import { tagIdsForObjectTypes } from '../object-type-pills';
import { TagAssignmentRepository, type TagAssignmentPrisma } from '../tag-assignment.repository';

function build(idsByType: Record<string, string[]>) {
  const assignments = new TagAssignmentRepository({} as unknown as TagAssignmentPrisma);
  const tagIdsUsedOn = vi
    .spyOn(assignments, 'tagIdsUsedOn')
    .mockImplementation(async (types) => [...new Set(types.flatMap((type) => idsByType[type] ?? []))]);
  return { assignments, tagIdsUsedOn };
}

describe('tagIdsForObjectTypes', () => {
  it('returns undefined without a pill or param, so the list stays unpinned', async () => {
    const { assignments, tagIdsUsedOn } = build({});

    await expect(
      tagIdsForObjectTypes(assignments, 'org-1', { filters: 'organization:eq:Acme' }),
    ).resolves.toBeUndefined();
    expect(tagIdsUsedOn).not.toHaveBeenCalled();
  });

  it('reads the tags used on every type the eq pills keep in one call', async () => {
    const { assignments, tagIdsUsedOn } = build({ DEVICE: ['tag-1', 'tag-2'], INTERFACE: ['tag-2', 'tag-3'] });

    const ids = await tagIdsForObjectTypes(assignments, 'org-1', {
      filters: 'objectType:eq:DEVICE|objectType:eq:INTERFACE',
    });

    expect(ids?.sort()).toEqual(['tag-1', 'tag-2', 'tag-3']);
    expect(tagIdsUsedOn).toHaveBeenCalledTimes(1);
    expect(tagIdsUsedOn.mock.calls[0][0]).toEqual(['DEVICE', 'INTERFACE']);
  });

  it('reads the legacy objectType param when no pill names the type', async () => {
    const { assignments, tagIdsUsedOn } = build({ PREFIX: ['tag-9'] });

    await expect(tagIdsForObjectTypes(assignments, null, { objectType: 'PREFIX' })).resolves.toEqual(['tag-9']);
    expect(tagIdsUsedOn).toHaveBeenCalledTimes(1);
  });

  it('pins to no tag when the param and the pills disagree', async () => {
    const { assignments } = build({ DEVICE: ['tag-1'] });

    await expect(
      tagIdsForObjectTypes(assignments, null, { objectType: 'PREFIX', filters: 'objectType:eq:DEVICE' }),
    ).resolves.toEqual([]);
  });
});
