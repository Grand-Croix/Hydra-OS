import { CircuitTerminationSideSchema } from '@repo/api-client';
import { Outlet, createFileRoute, notFound } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/terminations/$side')({
  params: {
    parse: ({ side }) => {
      const parsed = CircuitTerminationSideSchema.safeParse(side);
      if (!parsed.success) throw notFound();
      return { side: parsed.data };
    },
    stringify: ({ side }) => ({ side }),
  },
  loader: ({ params }) => params.side,
  staticData: { breadcrumb: (side) => `Termination ${String(side)}` },
  component: Outlet,
});
