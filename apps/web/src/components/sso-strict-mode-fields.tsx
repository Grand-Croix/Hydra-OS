import { useState } from 'react';
import type { Control, UseFormSetValue } from 'react-hook-form';
import { z } from 'zod';

import { useSession } from '@repo/auth/client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { FormCheckbox } from '@repo/ui/form/form-checkbox';
import { FormSelect } from '@repo/ui/form/form-select';
import type { SsoSettingsFormValues } from '~/components/sso-settings-card';
import { useIsOwnerCapableActor } from '~/hooks/use-is-owner-capable-actor';
import { tsr } from '~/lib/api';

type StrictModeFormValues = {
  strict: boolean;
  // blank means no account
  breakGlassUserId: string;
  demoteOnMissingClaim: boolean;
};

export type StrictModeSource = {
  strict: boolean;
  breakGlassUserId: string | null;
  demoteOnMissingClaim: boolean;
};

const EMPTY_STRICT_MODE_VALUES: StrictModeFormValues = {
  strict: false,
  breakGlassUserId: '',
  demoteOnMissingClaim: false,
};

/** The strict options as one slice of the provider form; the settings card spreads each part into its own. */
export const strictModeForm = {
  shape: { strict: z.boolean(), breakGlassUserId: z.string(), demoteOnMissingClaim: z.boolean() },
  empty: EMPTY_STRICT_MODE_VALUES,
  refine(
    data: StrictModeFormValues & { required: boolean; rolesClaimName: string; defaultRoleId: string },
    ctx: z.RefinementCtx,
  ): void {
    const issue = (path: keyof StrictModeFormValues, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (data.strict && !data.required) issue('strict', 'Require SSO to turn on strict mode');
    else if (data.strict && data.breakGlassUserId === '') issue('breakGlassUserId', 'Select a break-glass account');
    if (data.demoteOnMissingClaim && data.rolesClaimName === '') {
      issue('demoteOnMissingClaim', 'Set a roles claim name to turn on demotion');
    } else if (data.demoteOnMissingClaim && data.defaultRoleId === '') {
      issue('demoteOnMissingClaim', 'Select a default role to turn on demotion');
    }
  },
  fromProvider(provider: StrictModeSource): StrictModeFormValues {
    return {
      strict: provider.strict,
      breakGlassUserId: provider.breakGlassUserId ?? '',
      demoteOnMissingClaim: provider.demoteOnMissingClaim,
    };
  },
  toBody(values: StrictModeFormValues): StrictModeSource {
    return {
      strict: values.strict,
      breakGlassUserId: values.breakGlassUserId === '' ? null : values.breakGlassUserId,
      demoteOnMissingClaim: values.demoteOnMissingClaim,
    };
  },
};

// the first page is the list: an organization with more owners than that names the account through the API
const BREAK_GLASS_CANDIDATE_PAGE_SIZE = 100;

const STRICT_DESCRIPTION =
  'Members act in this organization only through an SSO session. Owners are not exempt. Needs Require SSO and a break-glass account.';
const OWNER_ONLY_HINT = 'Only an owner can change strict mode or the break-glass account.';

export function SsoStrictModeFields({
  control,
  setValue,
  organizationId,
  domainVerified,
  ownerOnlyLocked,
}: {
  control: Control<SsoSettingsFormValues>;
  setValue: UseFormSetValue<SsoSettingsFormValues>;
  organizationId: string;
  domainVerified: boolean;
  /** The caller has a catalog role that is not owner-capable, so the hub refuses a change of the two owner controls. */
  ownerOnlyLocked: boolean;
}) {
  const [confirmStrictOpen, setConfirmStrictOpen] = useState(false);

  const membersQuery = tsr.getOrganizationMemberships.useQuery({
    queryKey: ['memberships', organizationId, 'break-glass-candidates'],
    queryData: { query: { pageSize: BREAK_GLASS_CANDIDATE_PAGE_SIZE } },
  });
  // same key as the default role picker of the card, so the pickers share one request
  const rolesQuery = tsr.listOrganizationRoles.useQuery({ queryKey: ['organization-roles', organizationId] });

  const roles = rolesQuery.data?.status === 200 ? rolesQuery.data.body : [];
  const ownerCapableRoleIds = new Set(roles.filter((role) => role.isOwnerCapable).map((role) => role.id));
  const self = useSession().data?.user;
  const { isOwnerCapableActor: callerIsOwnerCapable, isLoading: catalogLoading } = useIsOwnerCapableActor();

  const optionOf = (userId: string, email: string) => ({
    value: userId,
    label: userId === self?.id ? `${email} (you)` : email,
  });
  const catalogOwnerOptions = (membersQuery.data?.status === 200 ? membersQuery.data.body.data : [])
    .filter((member) => member.assignedRoleId !== null && ownerCapableRoleIds.has(member.assignedRoleId))
    .map((member) => optionOf(member.userId, member.user.email));
  // a role outside the catalog has no id in the member list, so the caller is the one such owner the card can know
  const selfOption =
    callerIsOwnerCapable && self && !catalogOwnerOptions.some((option) => option.value === self.id)
      ? [optionOf(self.id, self.email)]
      : [];
  const breakGlassOptions = [...catalogOwnerOptions, ...selfOption];
  const candidatesLoading = membersQuery.isLoading || rolesQuery.isLoading || catalogLoading;

  return (
    <>
      <FormCheckbox
        control={control}
        name="strict"
        label="Strict mode"
        disabled={!domainVerified || ownerOnlyLocked}
        description={ownerOnlyLocked ? `${STRICT_DESCRIPTION} ${OWNER_ONLY_HINT}` : STRICT_DESCRIPTION}
        onCheckedChange={(checked) => {
          if (checked) {
            setValue('strict', false, { shouldDirty: true });
            setConfirmStrictOpen(true);
          }
        }}
      />
      <FormSelect
        control={control}
        name="breakGlassUserId"
        label="Break-glass account"
        options={breakGlassOptions}
        clearable
        placeholder={candidatesLoading ? 'Loading owners...' : 'Select an owner'}
        description="The one owner who keeps password sign-in when the identity provider is not available. Each sign-in of this account is recorded."
        disabled={!domainVerified || candidatesLoading || ownerOnlyLocked}
      />
      <FormCheckbox
        control={control}
        name="demoteOnMissingClaim"
        label="Demote when the role claim is missing"
        disabled={!domainVerified}
        description="At SSO sign-in, a member whose role claim maps to no role moves to the default role. Owners are never changed. Run the connection test first."
      />

      <AlertDialog open={confirmStrictOpen} onOpenChange={setConfirmStrictOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Turn on strict mode?</AlertDialogTitle>
            <AlertDialogDescription>
              Password sign-in stops for every member, Owners included. Only the break-glass account keeps it. A member
              who is signed in with a password must sign in again with SSO.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setValue('strict', true, { shouldDirty: true });
                setConfirmStrictOpen(false);
              }}
            >
              Turn on strict mode
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
