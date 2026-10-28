import type { SupportContact } from '@repo/api-client';
import { z } from 'zod';

export const ContactRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string().nullable(),
  email: z.string(),
  phone: z.string().nullable(),
  tags: z.array(z.object({ label: z.string() })),
});
export type ContactRow = z.infer<typeof ContactRowSchema>;

// Prisma `include` entry for a parent's live support contacts, in the shape `ContactRowSchema` parses.
export const supportContactsInclude = {
  where: { deletedAt: null },
  orderBy: { name: 'asc' as const },
  select: {
    id: true,
    name: true,
    title: true,
    email: true,
    phone: true,
    tags: { where: { archivedAt: null }, select: { label: true } },
  },
};

export function toSupportContact(row: ContactRow): SupportContact {
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    email: row.email,
    phone: row.phone,
    roles: row.tags.map((tag) => tag.label),
  };
}
