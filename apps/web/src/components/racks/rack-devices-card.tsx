import type { DcimRackAssignment } from '@repo/api-client';
import { RackPlacementDialog, type RackPlacement } from '@repo/domain-ui/components/rack-placement-dialog';
import { rackAssignmentColumns, rackPositionLabel } from '@repo/domain-ui/components/rack-views';
import { deviceKindForRole } from '@repo/domain-ui/components/tag-counts';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { unwrapErrorMessage } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { HardDrive, MoveVertical, Plus, Unplug } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { RowEntityPanel } from '~/components/entity-panel';
import { RackableDeviceCombobox } from '~/components/fk-comboboxes';
import { DeviceChip, SummaryChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';

const columns = rackAssignmentColumns({
  renderDevice: (device) => <DeviceChip summary={device} />,
  renderModel: (model) => <SummaryChip kind="deviceModel" summary={model && { id: model.id, name: model.model }} />,
});

export function RackDevicesCard({ rackId }: { rackId: string }) {
  const { can } = usePermissions();
  const canEdit = can('dcim', 'update');
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ assignment?: DcimRackAssignment } | null>(null);
  const panel = useUrlPanel();
  const assign = tsr.assignDeviceToRack.useMutation({ meta: { silent: true } });
  const update = tsr.updateRackAssignment.useMutation({ meta: { silent: true } });
  const unassign = tsr.unassignDeviceFromRack.useMutation({ meta: { silent: true } });

  const { data, isPending } = tsr.listDcimRackAssignments.useQuery({
    queryKey: ['dcim-rack', rackId, 'assignments'],
    queryData: { query: { rackId, pageSize: 100 } },
  });
  const rows = data?.status === 200 ? data.body.data : [];

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dcim-rack', rackId] }),
      queryClient.invalidateQueries({ queryKey: ['dcim-racks'] }),
    ]);

  const place = async (deviceId: string, placement: RackPlacement) => {
    const current = dialog?.assignment;
    try {
      const response = current
        ? await update.mutateAsync({ params: { id: current.id }, body: placement })
        : await assign.mutateAsync({ body: { rackId, deviceId, ...placement } });
      if (response.status !== 200 && response.status !== 201) {
        toast.error(unwrapErrorMessage(response, 'Failed to save the placement'));
        return false;
      }
      await refresh();
      toast.success(`${response.body.device.name} placed at ${rackPositionLabel(response.body.position)}`);
      return true;
    } catch (error) {
      toast.error(unwrapErrorMessage(error, 'Failed to save the placement'));
      return false;
    }
  };

  const unrack = async (assignment: DcimRackAssignment) => {
    const response = await unassign.mutateAsync({ params: { id: assignment.id }, body: {} });
    if (response.status !== 204) {
      toast.error(unwrapErrorMessage(response, 'Failed to unrack the device'));
      return;
    }
    await refresh();
    toast.success(`${assignment.device.name} unracked`);
  };

  const actionColumn: ColumnDef<DcimRackAssignment> = {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <div className="flex justify-end gap-1">
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Move ${row.original.device.name}`}
          onClick={() => setDialog({ assignment: row.original })}
        >
          <MoveVertical className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Unrack ${row.original.device.name}`}
          onClick={() => void unrack(row.original)}
        >
          <Unplug className="h-4 w-4" />
        </Button>
      </div>
    ),
  };
  const current = dialog?.assignment;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="h-5 w-5" />
            Devices
          </CardTitle>
          <CardDescription>Every device racked here, lowest unit first; 0U devices last.</CardDescription>
        </div>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setDialog({})}>
            <Plus className="mr-2 h-4 w-4" />
            Rack device
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <DataTable
          columns={canEdit ? [...columns, actionColumn] : columns}
          data={rows}
          enablePagination={false}
          emptyMessage={isPending ? 'Loading…' : 'No devices racked here'}
          onRowClick={(row) => panel.openPanel(row.device.id)}
        />
      </CardContent>
      <RowEntityPanel
        rows={rows.map(({ device }) => ({ id: device.id, kind: deviceKindForRole(device.role) }))}
        panel={panel}
      />
      <RackPlacementDialog
        open={dialog !== null}
        onOpenChange={(open) => !open && setDialog(null)}
        title={current ? `Move ${current.device.name}` : 'Rack a device'}
        current={current && { deviceId: current.device.id, ...current }}
        devicePicker={
          current
            ? undefined
            : (control) => <RackableDeviceCombobox control={control} name="deviceId" rackId={rackId} />
        }
        onSubmit={place}
      />
    </Card>
  );
}
