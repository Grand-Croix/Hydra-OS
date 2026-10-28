import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/manufacturers')({
  staticData: { breadcrumb: 'Manufacturers' },
  component: Outlet,
});
