import { z } from 'zod';

export const facilityFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  operator: z.string(),
  website: z.union([z.string().url('Must be a valid URL'), z.literal('')]),
  notes: z.string(),
});

export type FacilityFormData = z.infer<typeof facilityFormSchema>;

export const EMPTY_FACILITY_FORM: FacilityFormData = { name: '', operator: '', website: '', notes: '' };

export function toFacilityBody(data: FacilityFormData) {
  return {
    name: data.name,
    operator: data.operator || null,
    website: data.website || null,
    notes: data.notes || null,
  };
}

export const colocationFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  notes: z.string(),
});

export type ColocationFormData = z.infer<typeof colocationFormSchema>;

export const EMPTY_COLOCATION_FORM: ColocationFormData = { name: '', notes: '' };

export function toColocationBody(data: ColocationFormData) {
  return { name: data.name, notes: data.notes || null };
}
