import type { ReactNode } from 'react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';

/** Renders children only for the instance operator; writes on global catalogs are gated this way. */
export function OperatorOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const { isInstanceOperator, isPending } = useIsInstanceOperator();
  if (isPending) return null;
  return isInstanceOperator ? children : fallback;
}
