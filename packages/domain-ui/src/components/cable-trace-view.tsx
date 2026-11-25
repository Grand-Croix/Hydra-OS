import type {
  CircuitSummary,
  DcimCableTrace,
  DcimCableTraceEnd,
  DcimCableTraceHop,
  DcimCableTraceSegment,
} from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { CableTracePath, type CableTraceEndView } from '@repo/ui/components/cable-trace';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { farEnd } from '@repo/ui/components/connection-card';
import { DataTable } from '@repo/ui/components/data-table';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { ChipButton } from '@repo/ui/components/link-chip';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { cableLabel, cableLengthLabel, cableTypeLabel, pathLengthLabel } from '@repo/utils';
import type { ColumnDef } from '@tanstack/react-table';
import { Cable, GitFork, Route, Ruler } from 'lucide-react';
import type { ReactNode } from 'react';
import { CableStatusBadge } from './cable-badges';

type HopPort = { id: string; name: string };

export interface CableTraceViewProps {
  trace: DcimCableTrace;
  /** The app's device (or circuit) and port chips for one end of a segment. */
  endChips: (end: DcimCableTraceEnd) => CableTraceEndView;
  /** The app's device (or circuit) and port fact boxes for the origin, shown in the header. */
  originFacts: (end: DcimCableTraceEnd) => ReactNode;
  hopPortChip: (kind: 'frontPort' | 'rearPort', port: HopPort) => ReactNode;
  circuitChip: (circuit: CircuitSummary) => ReactNode;
  onOpenCable: (cableId: string) => void;
}

/** What owns a trace end: its device, or the circuit of a circuit side. */
export function traceEndOwner(end: DcimCableTraceEnd): string {
  return end.device?.name ?? end.circuit?.cid ?? end.port.name;
}

/** `Connections › Trace › <device> › <port>`. */
export function cableTraceCrumbs(trace: DcimCableTrace | undefined, connectionsPath: string) {
  return [
    { label: 'Connections', path: connectionsPath },
    { label: 'Trace' },
    ...(trace ? [{ label: traceEndOwner(trace.origin) }, { label: trace.origin.port.name }] : []),
  ];
}

export function CableTraceSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function CableCell({ cable, onOpen }: { cable: DcimCableTraceSegment['cable']; onOpen: (id: string) => void }) {
  const type = cableTypeLabel(cable.type);
  const length = cableLengthLabel(cable);
  return (
    <>
      <ChipButton icon={Cable} label={cableLabel(cable)} onClick={() => onOpen(cable.id)} />
      <CableStatusBadge status={cable.status} />
      {type ? (
        <Badge variant="outline" size="sm">
          {type}
        </Badge>
      ) : null}
      {length ? <span className="text-muted-foreground text-xs">{length}</span> : null}
    </>
  );
}

/** Cable trace page: header with origin and summary, the path, and the related paths through a patch-panel port. */
export function CableTraceView({
  trace,
  endChips,
  originFacts,
  hopPortChip,
  circuitChip,
  onOpenCable,
}: CableTraceViewProps) {
  const { origin } = trace;
  useDocumentTitle(`Trace ${traceEndOwner(origin)} › ${origin.port.name}`);
  const hopView = (hop: DcimCableTraceHop) =>
    'circuit' in hop
      ? { from: `Side ${hop.fromSide}`, to: `Side ${hop.toSide}`, detail: circuitChip(hop.circuit) }
      : {
          from: hopPortChip('frontPort', hop.frontPort),
          to: hopPortChip('rearPort', hop.rearPort),
          detail: `position ${hop.position}`,
        };

  const pathEnd = (end: DcimCableTraceEnd | null) =>
    end ? farEnd(endChips(end)) : <span className="text-text-muted text-xs">Incomplete</span>;
  const relatedColumns: ColumnDef<DcimCableTrace['relatedPaths'][number]>[] = [
    { id: 'origin', header: 'Origin', cell: ({ row }) => pathEnd(row.original.origin) },
    { id: 'destination', header: 'Destination', cell: ({ row }) => pathEnd(row.original.destination) },
    { accessorKey: 'segmentCount', header: 'Segments' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text="Cable trace" />}
        meta={
          <Badge variant={trace.complete ? 'success' : 'warning'} size="sm">
            {trace.complete ? 'Trace completed' : 'Incomplete'}
          </Badge>
        }
        facts={
          <>
            {originFacts(origin)}
            <HeaderFact label="Segments" icon={Cable}>
              {trace.segments.length}
            </HeaderFact>
            <HeaderFact label="Total length" icon={Ruler}>
              {pathLengthLabel(trace.totalLengthM, trace.lengthDefinitive)}
            </HeaderFact>
          </>
        }
      />
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Route className="h-5 w-5" />
              Path
            </CardTitle>
            <CardDescription>
              Each cable from this port to the far end, through any patch panels and circuits.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CableTracePath
              segments={trace.segments.map((segment) => ({
                key: segment.cable.id,
                near: endChips(segment.near),
                cable: <CableCell cable={segment.cable} onOpen={onOpenCable} />,
                far: segment.far ? endChips(segment.far) : null,
              }))}
              hops={trace.hops.map(hopView)}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitFork className="h-5 w-5" />
              Related paths
            </CardTitle>
            <CardDescription>
              Every path through this port when it sits on a patch panel; none for an endpoint.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DataTable columns={relatedColumns} data={trace.relatedPaths} emptyMessage="None found" />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
