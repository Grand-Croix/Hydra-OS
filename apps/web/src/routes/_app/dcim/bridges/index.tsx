import { createFileRoute } from '@tanstack/react-router';
import { redirectRetiredZctrlPath } from './-retired-redirect';

// Retired list URL: the zone controller page moved to /dcim/zctrls, so this answers with a redirect.
export const Route = createFileRoute('/_app/dcim/bridges/')({
  beforeLoad: ({ location }) => redirectRetiredZctrlPath(location),
});
