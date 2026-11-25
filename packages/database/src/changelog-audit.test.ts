import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHANGELOG_ACTOR_ID,
  CHANGELOG_ACTOR_TYPE,
  CHANGELOG_ORGANIZATION_ID,
  applyChangelogAuditSettings,
  changelogAuditQuery,
} from './changelog-audit.js';

describe('changelog audit settings', () => {
  it('builds a transaction-local set_config for the actor and organization', async () => {
    const seen: unknown[] = [];
    await applyChangelogAuditSettings(
      async (query) => {
        seen.push(query);
      },
      { actorId: null, actorType: 'DATABASE', organizationId: 'org-1' },
    );

    expect(seen).toEqual([changelogAuditQuery({ actorId: null, actorType: 'DATABASE', organizationId: 'org-1' })]);
    const query = changelogAuditQuery({ actorId: 'user-1', actorType: 'UI', organizationId: null });
    expect(query.sql).toContain('true');
    expect(query.args).toEqual([
      CHANGELOG_ACTOR_ID,
      'user-1',
      CHANGELOG_ACTOR_TYPE,
      'UI',
      CHANGELOG_ORGANIZATION_ID,
      '',
    ]);
  });

  it('replaces the device and server changelog function without dropping the diff', () => {
    const sql = readFileSync(
      new URL('../prisma/migrations/20261124120100_changelog_trigger_actor/migration.sql', import.meta.url),
      'utf8',
    );
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.changelog_trigger_func()');
    expect(sql).toContain(`current_setting('${CHANGELOG_ACTOR_ID}', true)`);
    expect(sql).toContain(`current_setting('${CHANGELOG_ACTOR_TYPE}', true)`);
    expect(sql).toContain(`current_setting('${CHANGELOG_ORGANIZATION_ID}', true)`);
    expect(sql).toContain('session_user');
    expect(sql).toContain("'DATABASE'");
    expect(sql).toContain("t.typname = 'RequestSource'");
    expect(sql).toContain('pg_enum');
    expect(sql).not.toContain("NOT IN ('UI'");
    expect(sql).toContain("v_row ? 'organizationId'");
    expect(sql).toContain('json_diff');
    expect(sql).not.toContain('supplierId');
  });
});
