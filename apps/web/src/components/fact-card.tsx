import { FactCard as SharedFactCard } from '@repo/ui/components/fact-card';
import type { ComponentProps } from 'react';

/** The shared fact card at the hub's full title size. */
export function FactCard(props: ComponentProps<typeof SharedFactCard>) {
  return <SharedFactCard size="md" {...props} />;
}
