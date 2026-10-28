import { ASN_MAX, ASN_MIN, ASN_RANGE_MESSAGE } from '@repo/api-client';
import { z } from 'zod';

export const asnFormSchema = z.object({
  asn: z.coerce.number().int().min(ASN_MIN, ASN_RANGE_MESSAGE).max(ASN_MAX, ASN_RANGE_MESSAGE),
  description: z.string(),
});

export type AsnFormData = z.infer<typeof asnFormSchema>;
