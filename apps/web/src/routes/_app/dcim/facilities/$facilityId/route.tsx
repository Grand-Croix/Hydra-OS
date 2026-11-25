import type { FacilityDetail } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute, notFound, useMatches } from '@tanstack/react-router';
import { Briefcase, Contact, Hotel, Pencil, Trash2 } from 'lucide-react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';
import { FACILITY_TABS } from './-facility-tabs';

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId')({
  staticData: { breadcrumb: (data) => (data as FacilityDetail)?.name ?? 'Facility' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['facility', params.facilityId],
      queryFn: () => tsr.getFacility.query({ params: { facilityId: params.facilityId } }),
    });
    // A loader throw skips the component, so a 404 must take the notFound path to show the not-found copy.
    if (response.status === 404) throw notFound();
    if (response.status !== 200) throw new Error('Failed to load facility');
    return response.body;
  },
  component: FacilityLayout,
  notFoundComponent: FacilityNotFound,
});

function FacilityNotFound() {
  return <p className="text-text-muted py-8 text-center">Facility not found.</p>;
}

function FacilityLayout() {
  const { facilityId } = Route.useParams();
  const basePath = `/dcim/facilities/${facilityId}`;
  const hideHeader = useMatches().some((m) => m.staticData?.hideFacilityHeader);
  const { isInstanceOperator } = useIsInstanceOperator();

  const { data, isPending } = tsr.getFacility.useQuery({
    queryKey: ['facility', facilityId],
    queryData: { params: { facilityId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Facility Detail');

  if (hideHeader) return <Outlet />;

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) return <FacilityNotFound />;

  const facility = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={facility.name} />}
        facts={
          <>
            <HeaderFact label="Operator" icon={Briefcase}>
              {facility.operator}
            </HeaderFact>
            <HeaderFactLink
              to="/dcim/facilities/$facilityId/colocations"
              params={{ facilityId }}
              label="Colocations"
              icon={Hotel}
            >
              {facility.colocationCount}
            </HeaderFactLink>
            <HeaderFactLink
              to="/dcim/facilities/$facilityId/contacts"
              params={{ facilityId }}
              label="Contacts"
              icon={Contact}
            >
              {facility.contactCount}
            </HeaderFactLink>
          </>
        }
        actions={
          isInstanceOperator && (
            <>
              <ButtonLink variant="outline" size="sm" to="/dcim/facilities/$facilityId/edit" params={{ facilityId }}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
              <ButtonLink
                variant="destructive"
                size="sm"
                to="/dcim/facilities/$facilityId/delete"
                params={{ facilityId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            </>
          )
        }
      >
        <DetailTabs basePath={basePath} tabs={FACILITY_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
