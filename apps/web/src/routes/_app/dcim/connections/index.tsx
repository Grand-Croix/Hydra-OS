import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/dcim/connections/')({
  beforeLoad: () => {
    throw redirect({ to: '/dcim/connections/cables', replace: true });
  },
});
