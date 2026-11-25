import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import type { ServerTab } from '@repo/domain-ui/hooks/server-tabs';
import { Button } from '@repo/ui/components/button';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Outlet, useNavigate } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

import { StackPhaseBadge } from '../-phase-badge';

const STACK_TABS: readonly ServerTab[] = [
  { name: 'Overview', segment: '' },
  { name: 'Graph', segment: 'graph' },
];

export const Route = createFileRoute('/_app/stacks/$stackId')({
  staticData: { breadcrumb: 'Stack' },
  component: StackDetailLayout,
});

function StackDetailLayout() {
  const { stackId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending } = tsr.getStackById.useQuery({
    queryKey: ['stack', stackId],
    queryData: { params: { id: stackId } },
    refetchInterval: 5000,
  });

  const pause = tsr.pauseStack.useMutation({ meta: { successMessage: 'Pause requested' } });
  const resume = tsr.resumeStack.useMutation({ meta: { successMessage: 'Resume requested' } });
  const remove = tsr.deleteStack.useMutation({ meta: { successMessage: 'Teardown requested' } });

  const graph = data?.status === 200 ? data.body : undefined;
  useDocumentTitle(graph ? `Stack · ${graph.name}` : 'Stack');

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['stack', stackId] });

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!graph) {
    return <p className="text-muted-foreground py-8 text-center">Stack not found.</p>;
  }

  const paused = graph.phase === 'Paused';

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={graph.name} />}
        meta={<StackPhaseBadge phase={graph.phase} />}
        actions={
          <>
            {paused ? (
              <Button
                variant="outline"
                size="sm"
                disabled={resume.isPending}
                onClick={() => void resume.mutateAsync({ params: { id: stackId }, body: {} }).then(invalidate)}
              >
                Resume
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                disabled={pause.isPending}
                onClick={() => void pause.mutateAsync({ params: { id: stackId }, body: {} }).then(invalidate)}
              >
                Pause
              </Button>
            )}
            <Button
              variant="destructive"
              size="sm"
              disabled={remove.isPending}
              onClick={() => {
                if (
                  !window.confirm(
                    `Tear down and remove stack "${graph.name}"? This runs teardown and releases its hosts.`,
                  )
                )
                  return;
                void remove
                  .mutateAsync({ params: { id: stackId }, body: {} })
                  .then(() => queryClient.invalidateQueries({ queryKey: ['stacks'] }))
                  .then(() => navigate({ to: '/stacks' }));
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <DetailTabs basePath={`/stacks/${stackId}`} tabs={STACK_TABS} />
      </PageHeader>

      <Outlet />
    </div>
  );
}
