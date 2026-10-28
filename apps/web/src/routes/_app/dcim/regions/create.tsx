import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import {
  parseRegionBoundaryJson,
  parseRegionFormNumbers,
  REGION_FORM_DEFAULTS,
  regionFormSchema,
  type RegionFormData,
} from './-region-form';
import { RegionFormFields } from './-region-form-fields';

export const Route = createFileRoute('/_app/dcim/regions/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateRegionPage,
});

export function CreateRegionPage() {
  useDocumentTitle('Create Region');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { mutateAsync: createRegion, isPending } = tsr.createRegion.useMutation({
    meta: { successMessage: 'Region created' },
  });

  const { control, handleSubmit } = useForm<RegionFormData>({
    resolver: zodResolver(regionFormSchema),
    defaultValues: REGION_FORM_DEFAULTS,
  });

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) navigate({ to: '/dcim/regions' });
  }, [isCapabilityPending, isInstanceOperator, navigate]);

  if (isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;

  const onSubmit = async (data: RegionFormData) => {
    try {
      const { priority, centroidLat, centroidLng } = parseRegionFormNumbers(data);
      const boundary = parseRegionBoundaryJson(data.boundaryJson);
      await createRegion({
        body: {
          name: data.name,
          slug: data.slug || null,
          description: data.description || null,
          color: data.color || null,
          priority,
          centroidLat,
          centroidLng,
          boundary,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ['regions'] });
      navigate({ to: '/dcim/regions' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invalid form values');
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Region Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <RegionFormFields control={control} />
          </CardContent>
        </Card>

        <div className="flex gap-2">
          <Button type="submit" disabled={isPending}>
            {isPending ? 'Creating...' : 'Create Region'}
          </Button>
          <Button type="button" variant="outline" onClick={() => navigate({ to: '/dcim/regions' })}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
