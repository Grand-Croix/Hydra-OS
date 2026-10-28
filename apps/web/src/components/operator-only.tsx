import type { ReactNode } from 'react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';

/** Renders children only for the instance operator; writes on global catalogs are gated this way. */
export function OperatorOnly({ children }: { children: ReactNode }) {
  const { isInstanceOperator } = useIsInstanceOperator();
  return isInstanceOperator ? children : null;
}
