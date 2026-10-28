import { zodResolver } from '@hookform/resolvers/zod';
import type { Circuit } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { entityIcon } from '~/components/entity-chip';
import { tsr } from '~/lib/api';
import {
  CircuitFormFields,
  circuitFormSchema,
  circuitFormValues,
  toCircuitBody,
  type CircuitFormData,
} from '../-circuit-form';
import { useCircuit, useRefreshCircuits } from '../-use-circuit';

const CircuitIcon = entityIcon('circuit');

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditCircuitPage,
});

function EditCircuitPage() {
  const { circuitId } = Route.useParams();
  const { item: circuit, isPending } = useCircuit(circuitId);

  if (isPending) return <Skeleton className="h-64" />;
  if (!circuit) return null;
  return <EditCircuitForm key={circuit.id} circuit={circuit} />;
}

function EditCircuitForm({ circuit }: { circuit: Circuit }) {
  const navigate = useNavigate();
  const refresh = useRefreshCircuits();
  const { mutateAsync, isPending } = tsr.updateCircuit.useMutation({ meta: { successMessage: 'Circuit updated' } });
  const params = { circuitId: circuit.id };

  const { control, handleSubmit } = useForm<CircuitFormData>({
    resolver: zodResolver(circuitFormSchema),
    defaultValues: circuitFormValues(circuit),
  });

  const onSubmit = async (data: CircuitFormData) => {
    await mutateAsync({ params: { id: circuit.id }, body: toCircuitBody(data) });
    await refresh();
    navigate({ to: '/circuits/circuits/$circuitId', params });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CircuitIcon className="h-5 w-5" />
          Edit Circuit
        </CardTitle>
        <CardDescription>Update details for {circuit.cid}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <CircuitFormFields control={control} circuit={circuit} />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: '/circuits/circuits/$circuitId', params })}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
