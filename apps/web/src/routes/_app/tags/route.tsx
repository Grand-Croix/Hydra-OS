import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/tags')({
  staticData: { breadcrumb: 'Tags' },
  component: Outlet,
});
