import { RackElevationDrawing, useRackElevationPanel } from '@repo/domain-ui/components/rack-views';
import { entityIcon, entityLink } from '~/components/entity-chip';
import { EntityPanel, hasPanel } from '~/components/entity-panel';
import { tsr } from '~/lib/api';

/** Rack drawing whose chips open the device's side panel on click and its page on double-click. */
export function RackElevation({ rackId, highlightDeviceId }: { rackId: string; highlightDeviceId?: string }) {
  const { data, isPending } = tsr.getDcimRackElevation.useQuery({
    queryKey: ['dcim-rack', rackId, 'elevation'],
    queryData: { params: { id: rackId }, query: {} },
  });
  const elevation = data?.status === 200 ? data.body : null;
  const { deviceView, panel, closePanel, stepPanel } = useRackElevationPanel({
    elevation,
    icon: entityIcon,
    link: entityLink,
    hasPanel,
  });

  return (
    <>
      <RackElevationDrawing
        elevation={elevation}
        isPending={isPending}
        highlightDeviceId={highlightDeviceId}
        deviceView={deviceView}
      />
      {panel ? <EntityPanel kind={panel.kind} id={panel.id} onClose={closePanel} onStep={stepPanel} /> : null}
    </>
  );
}
