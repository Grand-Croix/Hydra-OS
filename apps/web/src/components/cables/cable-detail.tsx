import { zodResolver } from '@hookform/resolvers/zod';
import {
  DcimCableTerminationTypeSchema,
  type DcimCable,
  type DcimCableSide,
  type DcimCableStatus,
} from '@repo/api-client';
import { cableFlags, CableStatusBadge } from '@repo/domain-ui/components/cable-badges';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CABLE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { SummaryRow } from '@repo/ui/components/detail-section';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { cableLabel, cableLengthLabel, cableTypeLabel } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftToLine, ArrowRightToLine, Info, Palette, Pencil, Plug, Ruler, Unplug } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { portEntityKind, TraceButton } from '~/components/connection-card';
import { EntityChip } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { EndOwnerChip, SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { CableTerminationFields } from './cable-termination-picker';
import { invalidateCable, useCable } from './use-cable';

const connectSchema = z.object({
  ownerId: z.string().min(1, 'Select a device or circuit'),
  type: DcimCableTerminationTypeSchema.or(z.literal('')),
  portId: z.string().min(1, 'Select a port'),
});
type ConnectFormData = z.infer<typeof connectSchema>;

function ConnectDialog({ cableId, side, onClose }: { cableId: string; side: DcimCableSide; onClose: () => void }) {
  const queryClient = useQueryClient();
  const connect = tsr.setDcimCableTermination.useMutation({
    meta: { successMessage: `Side ${side} connected` },
    onSuccess: async () => {
      await invalidateCable(queryClient, cableId);
      onClose();
    },
  });
  const { control, handleSubmit, setValue } = useForm<ConnectFormData>({
    resolver: zodResolver(connectSchema),
    defaultValues: { ownerId: '', type: '', portId: '' },
  });
  const resetPort = useCallback(() => setValue('portId', ''), [setValue]);
  const resetOwner = useCallback(() => setValue('ownerId', ''), [setValue]);

  const onSubmit = ({ type, portId }: ConnectFormData) => {
    if (!type) return;
    connect.mutate({ params: { id: cableId, side }, body: { type, id: portId } });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Connect side {side}</DialogTitle>
            <DialogDescription>Land this end of the cable on a free port or circuit side.</DialogDescription>
          </DialogHeader>
          <CableTerminationFields
            control={control}
            resetPort={resetPort}
            resetOwner={resetOwner}
            ownerName="ownerId"
            typeName="type"
            portName="portId"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={connect.isPending}>
              {connect.isPending ? 'Connecting...' : 'Connect'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CableEndCard({ cable, side }: { cable: DcimCable; side: DcimCableSide }) {
  const { can } = usePermissions();
  const [connecting, setConnecting] = useState(false);
  const end = side === 'A' ? cable.aTermination : cable.bTermination;

  return (
    <FactCard icon={side === 'A' ? ArrowLeftToLine : ArrowRightToLine} title={`${side} side`}>
      {end ? (
        <>
          <SummaryRow label="Zone">{end.zone ? <SummaryChip kind="zone" summary={end.zone} /> : null}</SummaryRow>
          <SummaryRow label="Rack">{end.rack ? <SummaryChip kind="rack" summary={end.rack} /> : null}</SummaryRow>
          <SummaryRow label={end.circuit ? 'Circuit' : 'Device'}>
            <EndOwnerChip end={end} />
          </SummaryRow>
          <SummaryRow label="Port">
            <EntityChip kind={portEntityKind[end.port.type]} id={end.port.id} label={end.port.name} />
          </SummaryRow>
        </>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <p className="text-text-muted text-sm">No termination</p>
          {can('dcim', 'update') ? (
            <Button variant="outline" size="sm" onClick={() => setConnecting(true)}>
              <Plug className="mr-2 h-4 w-4" />
              Connect
            </Button>
          ) : null}
        </div>
      )}
      {connecting ? <ConnectDialog cableId={cable.id} side={side} onClose={() => setConnecting(false)} /> : null}
    </FactCard>
  );
}

const STATUS_TOGGLES: DcimCableStatus[] = ['PLANNED', 'CONNECTED'];

function MarkStatusButtons({ cable }: { cable: DcimCable }) {
  const queryClient = useQueryClient();
  const update = tsr.updateDcimCable.useMutation({
    meta: { successMessage: 'Cable updated' },
    onSuccess: () => invalidateCable(queryClient, cable.id),
  });
  return STATUS_TOGGLES.filter((status) => status !== cable.status).map((status) => (
    <Button
      key={status}
      variant="outline"
      size="sm"
      disabled={update.isPending}
      onClick={() => update.mutate({ params: { id: cable.id }, body: { status } })}
    >
      Mark {status.toLowerCase()}
    </Button>
  ));
}

export function CableDetailLayout({ cableId, children }: { cableId: string; children: ReactNode }) {
  const { item: cable, isPending } = useCable(cableId);
  const { can, gate } = usePermissions();
  const edit = gate('dcim', 'update');
  const disconnect = gate('dcim', 'delete');
  useDocumentTitle(cable ? cableLabel(cable) : 'Cable');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!cable) {
    return <p className="text-text-muted py-8 text-center">Cable not found.</p>;
  }

  const type = cableTypeLabel(cable.type);
  const length = cableLengthLabel(cable);
  const traceStart = cable.aTermination ?? cable.bTermination;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={cableLabel(cable)} />}
        description={cable.description}
        meta={
          <>
            <CableStatusBadge status={cable.status} />
            {type ? <Badge variant="outline">{type}</Badge> : null}
            {cableFlags(cable)}
          </>
        }
        facts={
          <>
            <HeaderFact label="Length" icon={Ruler}>
              {length}
            </HeaderFact>
            <HeaderFact label="Color" icon={Palette}>
              {cable.color && <ColorSwatch color={cable.color} />}
            </HeaderFact>
          </>
        }
        tags={<TagsEditor key={cable.id} objectType="CABLE" objectId={cable.id} />}
        actions={
          <>
            {can('dcim', 'update') ? <MarkStatusButtons cable={cable} /> : null}
            {traceStart ? <TraceButton port={traceStart.port} /> : null}
            {edit.visible ? (
              <ButtonLink
                variant="outline"
                size="sm"
                disabled={edit.disabled}
                to="/dcim/cables/$cableId/edit"
                params={{ cableId }}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
            ) : null}
            {disconnect.visible ? (
              <ButtonLink
                variant="destructive"
                size="sm"
                disabled={disconnect.disabled}
                to="/dcim/cables/$cableId/delete"
                params={{ cableId }}
              >
                <Unplug className="mr-2 h-4 w-4" />
                Disconnect
              </ButtonLink>
            ) : null}
          </>
        }
      >
        <DetailTabs basePath={`/dcim/cables/${cableId}`} tabs={CABLE_TABS} />
      </PageHeader>
      {children}
    </div>
  );
}

export function CableDetailOverview({ cableId }: { cableId: string }) {
  const { item: cable } = useCable(cableId);
  if (!cable) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <CableEndCard cable={cable} side="A" />
        <CableEndCard cable={cable} side="B" />
      </FactGrid>
      <FactCard icon={Info} title="Details">
        <SummaryRow label="Label">{cable.label}</SummaryRow>
        <SummaryRow label="Type">{cableTypeLabel(cable.type)}</SummaryRow>
        <SummaryRow label="Color">{cable.color ? <ColorSwatch color={cable.color} /> : null}</SummaryRow>
        <SummaryRow label="Length">{cableLengthLabel(cable)}</SummaryRow>
        <SummaryRow label="Description">{cable.description}</SummaryRow>
        <SummaryRow label="Cable details">{cable.cableDetails}</SummaryRow>
      </FactCard>
    </div>
  );
}
