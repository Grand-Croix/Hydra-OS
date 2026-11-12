import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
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
} from '../-region-form';
import { RegionFormFields } from '../-region-form-fields';

export const Route = createFileRoute('/_app/dcim/regions/$regionId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditRegionPage,
});

export function EditRegionPage() {
  const { regionId } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isInstanceOperator, isPending: isCapabilityPending } = useIsInstanceOperator();

  const { data, isPending: isLoading } = tsr.getRegion.useQuery({
    queryKey: ['region', regionId],
    queryData: { params: { id: regionId } },
  });

  const updateMutation = tsr.updateRegion.useMutation({ meta: { successMessage: 'Region updated' } });

  const region = data?.status === 200 ? data.body : null;

  const {
    control,
    handleSubmit,
    reset,
    formState: { dirtyFields },
  } = useForm<RegionFormData>({
    resolver: zodResolver(regionFormSchema),
    defaultValues: REGION_FORM_DEFAULTS,
  });

  useEffect(() => {
    if (region) {
      reset({
        name: region.name,
        slug: region.slug,
        description: region.description ?? '',
        color: region.color ?? '',
        priority: String(region.priority),
        centroidLat: String(region.centroidLat),
        centroidLng: String(region.centroidLng),
        boundaryJson: JSON.stringify(region.boundary, null, 2),
      });
    }
  }, [region, reset]);

  useEffect(() => {
    if (!isCapabilityPending && !isInstanceOperator) {
      navigate({ to: '/dcim/regions/$regionId', params: { regionId } });
    }
  }, [isCapabilityPending, isInstanceOperator, navigate, regionId]);

  if (isLoading || isCapabilityPending || !isInstanceOperator) return <Skeleton className="h-64" />;
  if (!region) return null;

  const goBack = () => navigate({ to: '/dcim/regions/$regionId', params: { regionId } });

  // Only dirty fields are sent so an untouched slug is not re-derived on save.
  const onSubmit = async (formData: RegionFormData) => {
    try {
      const { priority, centroidLat, centroidLng } = parseRegionFormNumbers(formData);
      const boundary = dirtyFields.boundaryJson ? parseRegionBoundaryJson(formData.boundaryJson) : undefined;
      await updateMutation.mutateAsync({
        params: { id: regionId },
        body: {
          ...(dirtyFields.name ? { name: formData.name } : {}),
          ...(dirtyFields.slug ? { slug: formData.slug || null } : {}),
          ...(dirtyFields.description ? { description: formData.description || null } : {}),
          ...(dirtyFields.color ? { color: formData.color || null } : {}),
          ...(dirtyFields.priority ? { priority } : {}),
          ...(dirtyFields.centroidLat ? { centroidLat } : {}),
          ...(dirtyFields.centroidLng ? { centroidLng } : {}),
          ...(boundary !== undefined ? { boundary } : {}),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['regions'] }),
        queryClient.invalidateQueries({ queryKey: ['region', regionId] }),
      ]);
      // The Overview, Metadata and breadcrumb read the region loader data, and that match stays mounted from edit
      // back to the Overview, so its loader does not re-run on its own.
      await router.invalidate();
      goBack();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invalid form values');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Region</CardTitle>
        <CardDescription>Update details for {region.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <RegionFormFields control={control} />
          <div className="flex gap-2 pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button type="button" variant="outline" onClick={goBack}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
