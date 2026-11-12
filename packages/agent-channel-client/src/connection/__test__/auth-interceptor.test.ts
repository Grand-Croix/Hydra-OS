import { create } from '@bufbuild/protobuf';
import { createClient, createRouterTransport } from '@connectrpc/connect';
import { describe, expect, it } from 'vitest';

import { AgentService, RenewTokenRequestSchema } from '../../gen/brokkr/agent/v1/agent_pb';
import { bearerTokenInterceptor } from '../auth-interceptor';
import { CredentialHolder } from '../credential';

function clientSeeingHeaders(holder: CredentialHolder, preset?: string) {
  const seen: Array<string | null> = [];
  const transport = createRouterTransport(
    ({ service }) => {
      service(AgentService, {
        renewToken: (_req, ctx) => {
          seen.push(ctx.requestHeader.get('authorization'));
          return { newExpiresInS: 1 };
        },
      });
    },
    { transport: { interceptors: [bearerTokenInterceptor(holder)] } },
  );
  const client = createClient(AgentService, transport);
  const renew = () =>
    client.renewToken(create(RenewTokenRequestSchema, {}), {
      headers: preset === undefined ? undefined : { authorization: preset },
    });
  return { seen, renew };
}

describe('bearerTokenInterceptor', () => {
  it('attaches Authorization: Bearer <token>', async () => {
    const { seen, renew } = clientSeeingHeaders(new CredentialHolder('test-token'));

    await renew();

    expect(seen).toEqual(['Bearer test-token']);
  });

  it('overwrites any pre-existing authorization header', async () => {
    const { seen, renew } = clientSeeingHeaders(new CredentialHolder('fresh-token'), 'Bearer stale-token');

    await renew();

    expect(seen).toEqual(['Bearer fresh-token']);
  });

  it('reads the holder on every call so a rotated credential applies to the same transport', async () => {
    const holder = new CredentialHolder('bootstrap-token');
    const { seen, renew } = clientSeeingHeaders(holder);

    await renew();
    await holder.apply({ token: 'device-token', expiresInS: 60 });
    await renew();
    holder.use('next-token');
    await renew();

    expect(seen).toEqual(['Bearer bootstrap-token', 'Bearer device-token', 'Bearer next-token']);
  });

  it('fails the call instead of sending an empty bearer when no credential is loaded', async () => {
    const { seen, renew } = clientSeeingHeaders(new CredentialHolder());

    await expect(renew()).rejects.toThrow(/agent credential not loaded/);
    expect(seen).toEqual([]);
  });
});
