import { deviceRoleLabel, RackSpaceBar, RackStatusBadge } from '@repo/domain-ui/components/rack-views';
import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { createFileRoute, Link } from '@tanstack/react-router';
import { PackageOpen, Pencil, Ruler } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { useRack } from '~/components/racks/use-rack';
import { SummaryChip } from '~/components/summary-chips';

const RackIcon = entityIcon('rack');

// Roles with a hub list page; the others stay plain counts until their pages exist.
const UNRACKED_LIST_PATHS: Partial<
  Record<
    string,
    '/dcim/switches' | '/dcim/routers' | '/dcim/pdus' | '/dcim/cdus' | '/dcim/patch-panels' | '/dcim/rack-brushes'
  >
> = {
  Switch: '/dcim/switches',
  Router: '/dcim/routers',
  PDU: '/dcim/pdus',
  CDU: '/dcim/cdus',
  PatchPanel: '/dcim/patch-panels',
  RackBrush: '/dcim/rack-brushes',
};

export const Route = createFileRoute('/_app/dcim/racks/$rackId/')({
  component: RackOverview,
});

function RackOverview() {
  const { rackId } = Route.useParams();
  const { item: rack } = useRack(rackId);
  if (!rack) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FactCard
          icon={RackIcon}
          title="Rack"
          action={
            <ButtonLink
              variant="ghost"
              size="sm"
              className="h-7 px-2"
              to="/dcim/racks/$rackId/edit"
              params={{ rackId }}
            >
              <Pencil className="mr-1 h-3 w-3" />
              Edit
            </ButtonLink>
          }
        >
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={rack.zone} />
          </SummaryRow>
          <SummaryRow label="Region">
            <SummaryChip kind="region" summary={rack.zone.region} />
          </SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={rack.organization} />
          </SummaryRow>
          <SummaryRow label="Status">
            <RackStatusBadge status={rack.status} />
          </SummaryRow>
          <SummaryRow label="Role">
            <SummaryChip kind="rackRole" summary={rack.role} />
          </SummaryRow>
          <SummaryRow label="Facility ID">{rack.facilityId}</SummaryRow>
          <SummaryRow label="Description">{rack.description}</SummaryRow>
          <SummaryRow label="Serial">{rack.serial}</SummaryRow>
          <SummaryRow label="Asset tag">{rack.assetTag}</SummaryRow>
          <SummaryRow label="Space">
            <RackSpaceBar rack={rack} detailed className="w-72" />
          </SummaryRow>
        </FactCard>
        <div className="space-y-4">
          <FactCard icon={Ruler} title="Dimensions">
            <SummaryRow label="Height">{rack.heightU}U</SummaryRow>
            <SummaryRow label="Starting unit">U{rack.startingUnit}</SummaryRow>
            <SummaryRow label="Devices">{rack.deviceCount}</SummaryRow>
          </FactCard>
          <FactCard icon={PackageOpen} title="Unracked in this zone">
            {rack.unrackedInZone.length > 0 ? (
              rack.unrackedInZone.map(({ role, count }) => {
                const listPath = role && UNRACKED_LIST_PATHS[role];
                return (
                  <SummaryRow key={role ?? 'none'} label={deviceRoleLabel(role)}>
                    {listPath ? (
                      <Link
                        to={listPath}
                        search={{ filters: `zone:eq:${rack.zone.name}|unracked:eq:Yes` }}
                        className="text-primary hover:underline"
                      >
                        {count}
                      </Link>
                    ) : (
                      count
                    )}
                  </SummaryRow>
                );
              })
            ) : (
              <p className="text-text-muted text-sm">Every device in this zone is racked.</p>
            )}
          </FactCard>
        </div>
      </div>
    </div>
  );
}
