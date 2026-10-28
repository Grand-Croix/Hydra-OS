import { RackElevationTables } from '@repo/domain-ui/components/rack-views';
import { Rows3 } from 'lucide-react';
import { FactCard } from '~/components/fact-card';
import { DeviceChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

/** Table form of the elevation; the drawing replaces it in a later ticket. */
export function RackElevationCard({ rackId }: { rackId: string }) {
  const { data, isPending } = tsr.getDcimRackElevation.useQuery({
    queryKey: ['dcim-rack', rackId, 'elevation'],
    queryData: { params: { id: rackId }, query: {} },
  });

  return (
    <FactCard icon={Rows3} title="Elevation" description="Which device takes each unit, front and rear.">
      <RackElevationTables
        elevation={data?.status === 200 ? data.body : null}
        isPending={isPending}
        renderDevice={(device) => <DeviceChip key={device.id} summary={device} />}
      />
    </FactCard>
  );
}
