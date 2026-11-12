import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, getRouteApi, useNavigate, useRouter } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { peerGroupFormSchema, toPeerGroupBody, type PeerGroupFormData } from '../-peer-group-form';
import { PeerGroupFormFields } from '../-peer-group-form-fields';

const parentRoute = getRouteApi('/_app/bgp/peer-groups/$peerGroupId');

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId/edit')({
  staticData: { breadcrumb: 'Edit' },
  component: EditBgpPeerGroupPage,
});

function EditBgpPeerGroupPage() {
  const { peerGroupId } = Route.useParams();
  const group = parentRoute.useLoaderData();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();

  const updateMutation = tsr.updateBgpPeerGroup.useMutation({ meta: { successMessage: 'BGP peer group updated' } });

  const { control, handleSubmit } = useForm<PeerGroupFormData>({
    resolver: zodResolver(peerGroupFormSchema),
    defaultValues: { name: group?.name ?? '', description: group?.description ?? '' },
  });

  if (!group) return null;

  const goBack = () => navigate({ to: '/bgp/peer-groups/$peerGroupId', params: { peerGroupId } });

  const onSubmit = async (formData: PeerGroupFormData) => {
    await updateMutation.mutateAsync({ params: { id: peerGroupId }, body: toPeerGroupBody(formData) });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bgp-peer-groups'] }),
      queryClient.invalidateQueries({ queryKey: ['bgp-peer-group', peerGroupId] }),
      router.invalidate(),
    ]);
    goBack();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit Peer Group</CardTitle>
        <CardDescription>Update details for {group.name}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <PeerGroupFormFields control={control} />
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
