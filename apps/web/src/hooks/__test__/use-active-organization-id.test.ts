import { describe, expect, it, vi } from 'vitest';

vi.mock('@repo/auth/client', () => ({ useSession: vi.fn() }));

import { activeOrganizationIdOf } from '../use-active-organization-id';

describe('activeOrganizationIdOf', () => {
  it('gives the active organization id of a session', () => {
    expect(activeOrganizationIdOf({ user: { id: 'user-1' }, session: { activeOrganizationId: 'org-1' } })).toBe(
      'org-1',
    );
  });

  it.each([
    ['no session', undefined],
    ['a null session', null],
    ['a session that is not an object', 'org-1'],
    ['a session with no session record', { user: { id: 'user-1' } }],
    ['a session record that is not an object', { session: 'org-1' }],
    ['a session record with no active organization', { session: {} }],
    ['a null active organization', { session: { activeOrganizationId: null } }],
    ['an active organization id that is not a string', { session: { activeOrganizationId: 7 } }],
  ])('gives undefined for %s', (_name, session) => {
    expect(activeOrganizationIdOf(session)).toBeUndefined();
  });
});
