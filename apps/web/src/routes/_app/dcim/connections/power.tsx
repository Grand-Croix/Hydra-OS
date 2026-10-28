import { createFileRoute } from '@tanstack/react-router';
import { PowerConnectionTable } from '~/components/connections/connection-table';

export const Route = createFileRoute('/_app/dcim/connections/power')({
  component: PowerConnectionTable,
});
