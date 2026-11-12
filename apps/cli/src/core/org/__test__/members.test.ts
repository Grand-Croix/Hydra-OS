import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCliClient } from '../../client.js';
import { updateMemberRole } from '../members.js';

function stubHub404(message: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify({ statusCode: 404, message, error: 'Not Found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  );
}

describe('updateMemberRole 404 handling', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const client = () => createCliClient('http://hub.test', { apiKey: 'key' });

  it('reports a missing membership as not found', async () => {
    stubHub404('Member not found');

    await expect(updateMemberRole(client(), 'user-id', 'Member')).rejects.toThrow('Member not found: user-id');
  });

  it('does not report an existing member with a managed role as not found', async () => {
    stubHub404('Role not found');

    const call = updateMemberRole(client(), 'membership-id', 'Member');

    await expect(call).rejects.toThrow(
      'Member membership-id has a managed role that cannot be changed here (hub: Role not found)',
    );
    await expect(call).rejects.not.toThrow('Member not found');
  });
});
