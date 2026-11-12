import {
  RACK_ROLE_COLOR_MESSAGE,
  RackRoleColorSchema,
  RackRoleNameSchema,
  RackRoleUpdateSlugSchema,
  SLUG_MESSAGE,
  SLUG_PATTERN,
} from '@repo/api-client';
import { z } from 'zod';

// Edit accepts any stored slug so a legacy role stays editable; the API rejects a changed slug that is not kebab-case.
export const rackRoleEditFormSchema = z.object({
  name: RackRoleNameSchema,
  slug: RackRoleUpdateSlugSchema,
  color: z
    .string()
    .trim()
    .refine((value) => value === '' || RackRoleColorSchema.safeParse(value).success, {
      message: RACK_ROLE_COLOR_MESSAGE,
    }),
  description: z.string(),
});

export const rackRoleCreateFormSchema = rackRoleEditFormSchema.extend({
  slug: RackRoleUpdateSlugSchema.regex(SLUG_PATTERN, SLUG_MESSAGE),
});

export type RackRoleFormData = z.infer<typeof rackRoleEditFormSchema>;
