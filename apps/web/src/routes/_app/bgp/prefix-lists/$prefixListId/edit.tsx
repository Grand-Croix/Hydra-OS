import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { prefixListFormSchema, toPrefixListBody, type PrefixListFormData } from '../-prefix-list-form';
import { PrefixListFormFields } from '../-prefix-list-form-fields';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditPrefixListPage,
});

function EditPrefixListPage() {
  const { prefixListId } = Route.useParams();
  const list = parentRoute.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();

  const updateMutation = tsr.updatePrefixList.useMutation({ meta: { successMessage: 'Prefix list updated' } });

  const { control, handleSubmit } = useForm<PrefixListFormData>({
    resolver: zodResolver(prefixListFormSchema),
    defaultValues: { name: list.name, description: list.description ?? '', family: list.family ?? '' },
  });

  const goBack = () => navigate({ to: '/bgp/prefix-lists/$prefixListId', params: { prefixListId } });

  const onSubmit = async (formData: PrefixListFormData) => {
    await updateMutation.mutateAsync({ params: { id: prefixListId }, body: toPrefixListBody(formData) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['prefix-lists'] }),
      queryClient.invalidateQueries({ queryKey: ['prefix-list', prefixListId] }),
      router.invalidate(),
    ]);
    goBack();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Prefix List</CardTitle>
        <CardDescription>Update details for {list.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <PrefixListFormFields control={control} />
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
