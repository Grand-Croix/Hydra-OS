import { z } from 'zod';

/** Kebab-case shape `slugify` produces; rack role applies it on create and to a changed slug on update. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MESSAGE = 'Slug must use lowercase letters, numbers, and single hyphens';

export const SlugSchema = z.string().trim().regex(SLUG_PATTERN, SLUG_MESSAGE).describe('Kebab-case slug');

/**
 * Provider and circuit type slugs predate this rule and their edit forms resend the field on every
 * save, so an update only has to be kebab-case when it actually changes the stored value.
 */
export function isSlugUpdateAllowed(slug: string | undefined, storedSlug: string): boolean {
  return slug === undefined || slug === storedSlug || SLUG_PATTERN.test(slug);
}

/**
 * The optional-slug rule: blank means "derive it", an edit form may resend the stored slug
 * unchanged, anything else must be kebab-case. Shared by the request schemas and the forms so the
 * API 400 and the inline error are literally the same check.
 */
export function isSlugInputAllowed(value: string, storedSlug: string | null = null): boolean {
  return value === '' || value === storedSlug || SLUG_PATTERN.test(value);
}

/** Form-input counterpart of {@link isSlugUpdateAllowed}; pass the stored slug on an edit form. */
export function slugInputSchema(storedSlug: string | null = null) {
  return z
    .string()
    .trim()
    .min(1, 'Slug is required')
    .refine((value) => isSlugInputAllowed(value, storedSlug), SLUG_MESSAGE)
    .describe('Kebab-case slug, or the unchanged stored slug when editing');
}

/** Same rule for the forms whose slug the server derives when it is left blank, so `''` passes. */
export function optionalSlugInputSchema(storedSlug: string | null = null) {
  return z
    .string()
    .trim()
    .refine((value) => isSlugInputAllowed(value, storedSlug), SLUG_MESSAGE)
    .describe('Kebab-case slug, the unchanged stored slug when editing, or blank to derive it');
}

export const RequiredSlugInputSchema = slugInputSchema();
export const OptionalSlugInputSchema = optionalSlugInputSchema();
