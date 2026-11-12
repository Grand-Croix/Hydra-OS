import type { PrismaClient } from '@repo/database';
import { APIError } from 'better-auth/api';
import { z } from 'zod';

import { domainMatches } from './sso-gate.ts';

/** A member's assigned role as the gate reads it; the host decides whether it carries owner capability. */
export interface MemberRoleRow {
  rolePermissions: { permission: { resource: string; action: string } }[];
}

const PasswordAuthBodySchema = z.object({
  email: z.string().optional(),
});

const ResetTokenSchema = z.object({
  token: z.string().optional(),
});

const parseResetToken = (input: unknown): string | undefined => {
  const parsed = ResetTokenSchema.safeParse(input);
  return parsed.success ? parsed.data.token : undefined;
};

export const rejectSsoRequiredPasswordAuth = async (
  prismaClient: PrismaClient,
  body: unknown,
  isOwnerCapableRole: (role: MemberRoleRow) => boolean,
): Promise<void> => {
  const parsed = PasswordAuthBodySchema.safeParse(body);
  if (!parsed.success || !parsed.data.email) return;
  const email = parsed.data.email.trim().toLowerCase();
  const emailDomain = email.split('@')[1];
  if (!emailDomain) return;

  const providers = await prismaClient.ssoProvider.findMany({
    where: { required: true, enabled: true, organizationId: { not: null }, domainVerifiedAt: { not: null } },
  });
  const organizationIds = new Set(
    providers.flatMap((candidate) =>
      candidate.organizationId && domainMatches(emailDomain, candidate.domain) ? [candidate.organizationId] : [],
    ),
  );
  if (organizationIds.size === 0) return;

  const user = await prismaClient.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return;

  const members = await prismaClient.member.findMany({
    where: { userId: user.id, organizationId: { in: [...organizationIds] }, deletedAt: null },
    select: {
      assignedRole: {
        select: {
          rolePermissions: { select: { permission: { select: { resource: true, action: true } } } },
        },
      },
    },
  });
  if (members.length === 0) return;
  if (members.some((member) => isOwnerCapableRole(member.assignedRole))) return;

  throw new APIError('FORBIDDEN', { message: 'Your organization requires SSO sign-in. Use Sign in with SSO.' });
};

/** Resolves a verification identifier the way better-auth's own routes do — hashed storage and secondaryStorage included. */
export type FindVerificationValue = (identifier: string) => Promise<{ value: string } | null>;

export const rejectSsoRequiredPasswordReset = async (
  prismaClient: PrismaClient,
  body: unknown,
  query: unknown,
  isOwnerCapableRole: (role: MemberRoleRow) => boolean,
  findVerificationValue: FindVerificationValue,
): Promise<void> => {
  const token = parseResetToken(body) || parseResetToken(query);
  if (!token) return;

  const verification = await findVerificationValue(`reset-password:${token}`);
  if (!verification) return;

  const user = await prismaClient.user.findUnique({ where: { id: verification.value }, select: { email: true } });
  if (!user) return;

  await rejectSsoRequiredPasswordAuth(prismaClient, { email: user.email }, isOwnerCapableRole);
};
