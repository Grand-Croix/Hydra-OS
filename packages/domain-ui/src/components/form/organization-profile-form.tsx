import { OrganizationMetadataSchema } from '@repo/api-client';
import { z } from 'zod';

export type OrganizationProfile = { logo: string | null; metadata: string | null };

/** Blank clears; the stored value passes as-is, so one that predates these rules never blocks other edits. */
function blankStoredOr(schema: z.ZodType<string>, stored: string | null | undefined) {
  return z.string().superRefine((value, ctx) => {
    if (value === '' || value === stored) return;
    for (const issue of schema.safeParse(value).error?.issues ?? []) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue.message });
    }
  });
}

export function organizationProfileFormSchema(stored: OrganizationProfile | null) {
  return z.object({
    logo: blankStoredOr(z.string().url('Enter a valid URL'), stored?.logo),
    metadata: blankStoredOr(OrganizationMetadataSchema, stored?.metadata),
  });
}
export const ORGANIZATION_METADATA_HINT = 'A JSON object, at most 4096 characters.';

export type OrganizationProfileForm = z.infer<ReturnType<typeof organizationProfileFormSchema>>;

export function organizationProfileDefaults(organization: OrganizationProfile): OrganizationProfileForm {
  return { logo: organization.logo ?? '', metadata: organization.metadata ?? '' };
}

/** Sends only the fields that changed; an empty field clears the stored value. */
export function organizationProfileBody(form: OrganizationProfileForm, stored: OrganizationProfile) {
  const initial = organizationProfileDefaults(stored);
  return {
    ...(form.logo !== initial.logo ? { logo: form.logo || null } : {}),
    ...(form.metadata !== initial.metadata ? { metadata: form.metadata.trim() || null } : {}),
  };
}
