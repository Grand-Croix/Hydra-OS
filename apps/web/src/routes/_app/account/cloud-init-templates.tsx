import { CloudInitTemplatesTable } from '@repo/domain-ui/components/cloud-init-templates-table';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { FileCode } from 'lucide-react';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/account/cloud-init-templates')({
  staticData: { breadcrumb: 'Cloud-init Templates' },
  component: CloudInitTemplatesPage,
});

const QUERY_KEY = ['cloud-init-templates'];

function CloudInitTemplatesPage() {
  useDocumentTitle('Cloud-init Templates');
  const queryClient = useQueryClient();
  const { page, setPage, pageSize, setPageSize } = usePagination({ defaultPageSize: 20 });

  const { data } = tsr.listCloudInitTemplates.useQuery({
    queryKey: [...QUERY_KEY, page, pageSize],
    queryData: { query: { page, pageSize } },
    placeholderData: keepPreviousData,
  });
  const update = tsr.updateCloudInitTemplate.useMutation({ meta: { successMessage: 'Template updated' } });
  const remove = tsr.deleteCloudInitTemplate.useMutation({ meta: { successMessage: 'Template deleted' } });
  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileCode className="h-5 w-5" />
          Cloud-init Templates
        </CardTitle>
        <CardDescription>Templates saved from the provision form. Edit or remove them here.</CardDescription>
      </CardHeader>
      <CardContent>
        <CloudInitTemplatesTable
          templates={data?.status === 200 ? data.body.data : []}
          meta={data?.status === 200 ? data.body.meta : undefined}
          onPageChange={setPage}
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          emptyMessage="No templates yet. Save one from the provision form."
          saving={update.isPending}
          deleting={remove.isPending}
          onUpdate={async (id, body) => {
            await update.mutateAsync({ params: { id }, body });
            await refresh();
          }}
          onDelete={async (id) => {
            await remove.mutateAsync({ params: { id }, body: {} });
            await refresh();
          }}
        />
      </CardContent>
    </Card>
  );
}
