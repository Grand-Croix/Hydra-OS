import { createFileRoute, redirect } from '@tanstack/react-router';
import { isStacksEnabled } from '~/lib/env';

export function assertStacksEnabled(): void {
  if (!isStacksEnabled()) throw redirect({ to: '/dashboard', replace: true });
}

export const Route = createFileRoute('/_app/stacks')({
  beforeLoad: assertStacksEnabled,
});
