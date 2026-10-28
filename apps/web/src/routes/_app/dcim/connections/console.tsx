import { createFileRoute } from '@tanstack/react-router';
import { ConsoleConnectionTable } from '~/components/connections/connection-table';

export const Route = createFileRoute('/_app/dcim/connections/console')({
  component: ConsoleConnectionTable,
});
