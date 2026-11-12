import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/organizations/webhooks/deliveries')({
  beforeLoad: () => {
    throw redirect({ to: '/organizations/webhooks', replace: true });
  },
});
