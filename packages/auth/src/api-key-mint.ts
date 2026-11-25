import type { AuthClient } from './index.ts';

type CreateApiKey = AuthClient['api']['createApiKey'];
export type MintApiKeyBody = NonNullable<Parameters<CreateApiKey>[0]>['body'];
export type MintedApiKey = Awaited<ReturnType<CreateApiKey>>;

export interface ApiKeyMintDeps {
  authClient: {
    api: {
      createApiKey(args: { body: MintApiKeyBody }): Promise<MintedApiKey>;
      deleteApiKey(args: { body: { keyId: string }; headers?: Record<string, string> }): Promise<{ success: boolean }>;
    };
  };
  prisma: {
    apiKey: {
      update(args: { where: { id: string }; data: { organizationId: string } }): Promise<unknown>;
      delete(args: { where: { id: string } }): Promise<unknown>;
    };
  };
  logger: { warn(message: string): void; error(message: string): void };
}

export interface MintApiKeyWithOrgScopeInput extends ApiKeyMintDeps {
  body: MintApiKeyBody;
  organizationId: string;
  logLabel: string;
  headers?: Record<string, string>;
}

export interface DeleteApiKeyInput extends ApiKeyMintDeps {
  keyId: string;
  logLabel: string;
  headers?: Record<string, string>;
}

async function deleteApiKeyRow(
  { authClient, prisma, logger, keyId, headers }: DeleteApiKeyInput,
  unavailableMessage: string,
): Promise<void> {
  const deleted = await authClient.api
    .deleteApiKey(headers === undefined ? { body: { keyId } } : { body: { keyId }, headers })
    .catch(() => null);
  if (deleted?.success) return;
  logger.warn(unavailableMessage);
  await prisma.apiKey.delete({ where: { id: keyId } });
}

export async function revokeApiKeyWithFallback(input: DeleteApiKeyInput): Promise<void> {
  await deleteApiKeyRow(
    input,
    `Better Auth delete unavailable for ${input.logLabel} ${input.keyId}; deleting the row directly`,
  );
}

async function rollBackOrphanedApiKey(input: DeleteApiKeyInput): Promise<void> {
  try {
    await deleteApiKeyRow(
      input,
      `Better Auth rollback unavailable for orphaned ${input.logLabel} ${input.keyId}; deleting the row directly`,
    );
  } catch (error) {
    // not getErrorMessage: node loads this file as source and cannot load the root @repo/utils export
    const reason = error instanceof Error ? error.message : String(error);
    input.logger.error(
      `Failed to roll back orphaned ${input.logLabel} ${input.keyId} after org-scope update failure: ${reason}`,
    );
  }
}

export async function mintApiKeyWithOrgScope({
  body,
  organizationId,
  ...deps
}: MintApiKeyWithOrgScopeInput): Promise<MintedApiKey> {
  const result = await deps.authClient.api.createApiKey({ body });
  if (!result) return result;

  try {
    await deps.prisma.apiKey.update({ where: { id: result.id }, data: { organizationId } });
  } catch (error) {
    await rollBackOrphanedApiKey({ ...deps, keyId: result.id });
    throw error;
  }

  return result;
}
