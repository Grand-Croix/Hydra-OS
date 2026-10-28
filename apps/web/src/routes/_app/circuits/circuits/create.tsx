import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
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
} from './-circuit-form';
import { useRefreshCircuits } from './-use-circuit';

const CircuitIcon = entityIcon('circuit');

export const Route = createFileRoute('/_app/circuits/circuits/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateCircuitPage,
});

function CreateCircuitPage() {
  useDocumentTitle('Create Circuit');
  const navigate = useNavigate();
  const refresh = useRefreshCircuits();
  const { mutateAsync, isPending } = tsr.createCircuit.useMutation({ meta: { successMessage: 'Circuit created' } });

  const { control, handleSubmit } = useForm<CircuitFormData>({
    resolver: zodResolver(circuitFormSchema),
    defaultValues: circuitFormValues(),
  });

  const onSubmit = async (data: CircuitFormData) => {
    const response = await mutateAsync({ body: toCircuitBody(data) });
    await refresh();
    navigate({ to: '/circuits/circuits/$circuitId', params: { circuitId: response.body.id } });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CircuitIcon className="h-5 w-5" />
          Create Circuit
        </CardTitle>
        <CardDescription>Add its A and Z terminations on the circuit page once it exists.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <CircuitFormFields control={control} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => navigate({ to: '/circuits/circuits' })}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create Circuit'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
