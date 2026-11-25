import { createFileRoute } from '@tanstack/react-router';
import { redirectRetiredZctrlPath } from './-retired-redirect';

export const Route = createFileRoute('/_app/dcim/bridges/$')({
  beforeLoad: ({ location }) => redirectRetiredZctrlPath(location),
});
