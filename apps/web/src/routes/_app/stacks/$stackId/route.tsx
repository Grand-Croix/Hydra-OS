import { Button } from '@repo/ui/components/button';
import { Skeleton } from '@repo/ui/components/skeleton';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, useNavigate } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

import { StackPhaseBadge } from '../-phase-badge';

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
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-lg font-medium">{graph.name}</span>
          <StackPhaseBadge phase={graph.phase} />
        </div>
        <div className="flex gap-2">
          {paused ? (
            <Button
              variant="outline"
              disabled={resume.isPending}
              onClick={() => void resume.mutateAsync({ params: { id: stackId }, body: {} }).then(invalidate)}
            >
              Resume
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={pause.isPending}
              onClick={() => void pause.mutateAsync({ params: { id: stackId }, body: {} }).then(invalidate)}
            >
              Pause
            </Button>
          )}
          <Button
            variant="destructive"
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
        </div>
      </div>

      <nav className="flex gap-1 border-b">
        <Link
          to="/stacks/$stackId"
          params={{ stackId }}
          activeOptions={{ exact: true }}
          activeProps={{ className: 'border-primary text-foreground' }}
          className={TAB_CLASS}
        >
          Overview
        </Link>
        <Link
          to="/stacks/$stackId/graph"
          params={{ stackId }}
          activeProps={{ className: 'border-primary text-foreground' }}
          className={TAB_CLASS}
        >
          Graph
        </Link>
      </nav>

      <Outlet />
    </div>
  );
}

const TAB_CLASS =
  'text-muted-foreground hover:text-foreground -mb-px border-b-2 border-transparent px-3 py-2 text-sm font-medium';
