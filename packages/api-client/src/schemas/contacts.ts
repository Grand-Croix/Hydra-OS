import { z } from 'zod';

// Read-only support-contact shape shared by manufacturers, facilities and colocations.
export const SupportContactSchema = z.object({
  id: z.string().uuid().describe('Contact UUID'),
  name: z.string().describe('Contact name'),
  title: z.string().nullable().describe('Job title'),
  email: z.string().describe('Email address'),
  phone: z.string().nullable().describe('Phone number in E.164 format'),
  roles: z.array(z.string()).describe('Contact role labels, e.g. Support or Sales'),
});
export type SupportContact = z.infer<typeof SupportContactSchema>;
