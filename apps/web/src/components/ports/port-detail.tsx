import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { ConnectionPathBadge } from '@repo/ui/components/connection-card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { MetadataCard } from '@repo/ui/components/metadata-card';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { ConnectionCard } from '~/components/connection-card';
import { entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { DeviceChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { PORT_KINDS, type BasePortRow, type PortKind, type PortKindConfig } from './port-kinds';

interface PortDetailProps<K extends PortKind> {
  kind: K;
  portId: string;
}

export function PortDetailLayout<K extends PortKind>({
  kind,
  portId,
  children,
}: PortDetailProps<K> & { children: ReactNode }) {
  return (
    <PortDetailHeader config={PORT_KINDS[kind]} portId={portId}>
      {children}
    </PortDetailHeader>
  );
}

function PortDetailHeader<Row extends BasePortRow>({
  config,
  portId,
  children,
}: {
  config: PortKindConfig<Row>;
  portId: string;
  children: ReactNode;
}) {
  const { item: port, isPending } = config.useItem(portId);
  useDocumentTitle(port?.name ?? config.label);

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!port) {
    return <p className="text-text-muted py-8 text-center">{config.label} not found.</p>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={port.name} />}
        description={port.description ?? undefined}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <DeviceChip summary={port.device} />
            <ClickToCopyString value={port.id} />
            <Badge variant="outline">{config.label}</Badge>
            <ConnectionPathBadge status={port.pathStatus} />
          </div>
        }
        tags={<TagsEditor key={port.id} objectType={config.tagObjectType} objectId={port.id} />}
        actions={
          <>
            <ButtonLink variant="outline" size="sm" {...config.edit(port.id)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink variant="destructive" size="sm" {...config.remove(port.id)}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      />
      {children}
    </div>
  );
}

export function PortDetailOverview<K extends PortKind>({ kind, portId }: PortDetailProps<K>) {
  return <PortOverview config={PORT_KINDS[kind]} portId={portId} />;
}

function PortOverview<Row extends BasePortRow>({ config, portId }: { config: PortKindConfig<Row>; portId: string }) {
  const queryClient = useQueryClient();
  const { item: port } = config.useItem(portId);
  if (!port) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FactCard icon={entityIcon(config.entityKind)} title="Port">
          <SummaryRow label="Name">{port.name}</SummaryRow>
          {config.fields(port)}
          <SummaryRow label="Description">{port.description}</SummaryRow>
        </FactCard>
        <ConnectionCard
          port={{ type: config.terminationType, id: port.id, deviceId: port.deviceId }}
          connection={port}
          onChanged={() => void queryClient.invalidateQueries({ queryKey: [config.itemKey, portId] })}
        />
      </div>
      {config.detailExtras?.(port)}
      <MetadataCard id={port.id} createdAt={port.createdAt} updatedAt={port.updatedAt} />
    </div>
  );
}
