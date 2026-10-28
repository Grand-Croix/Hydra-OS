import { createFileRoute } from '@tanstack/react-router';
import { InterfaceConnectionTable } from '~/components/connections/connection-table';

export const Route = createFileRoute('/_app/dcim/connections/interfaces')({
  component: InterfaceConnectionTable,
});
