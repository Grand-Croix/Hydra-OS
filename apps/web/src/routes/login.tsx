import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';

import { sanitizeRedirect } from '~/lib/safe-redirect';

export const Route = createFileRoute('/login')({
  validateSearch: z.object({ redirect: z.string().optional() }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/auth/login', search: { redirect: sanitizeRedirect(search.redirect) }, replace: true });
  },
});
