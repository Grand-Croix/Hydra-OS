import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useForm } from 'react-hook-form';
import { tsr } from '~/lib/api';
import { peerGroupFormSchema, toPeerGroupBody, type PeerGroupFormData } from './-peer-group-form';
import { PeerGroupFormFields } from './-peer-group-form-fields';

export const Route = createFileRoute('/_app/bgp/peer-groups/create')({
  staticData: { breadcrumb: 'Create' },
  component: CreateBgpPeerGroupPage,
});

function CreateBgpPeerGroupPage() {
  useDocumentTitle('Create BGP Peer Group');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { mutateAsync: createPeerGroup, isPending } = tsr.createBgpPeerGroup.useMutation({
    meta: { successMessage: 'BGP peer group created' },
  });

  const { control, handleSubmit } = useForm<PeerGroupFormData>({
    resolver: zodResolver(peerGroupFormSchema),
    defaultValues: { name: '', description: '' },
  });

  const onSubmit = async (data: PeerGroupFormData) => {
    const response = await createPeerGroup({ body: toPeerGroupBody(data) });
    await queryClient.invalidateQueries({ queryKey: ['bgp-peer-groups'] });
    if (response.status === 201) {
      navigate({ to: '/bgp/peer-groups/$peerGroupId', params: { peerGroupId: response.body.id } });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Peer Group Details</CardTitle>
          <CardDescription>A named policy that BGP sessions reference.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <PeerGroupFormFields control={control} />
        </CardContent>
      </Card>
      <div className="flex gap-2">
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Creating...' : 'Create Peer Group'}
        </Button>
        <Button type="button" variant="outline" onClick={() => navigate({ to: '/bgp/peer-groups' })}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
