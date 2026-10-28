import {
  DcimConsolePortListQuerySchema,
  DcimConsolePortTypeSchema,
  DcimConsoleServerPortListQuerySchema,
  DcimFrontPortListQuerySchema,
  DcimPowerOutletListQuerySchema,
  DcimPowerPortListQuerySchema,
  DcimRearPortListQuerySchema,
  type DcimCableTerminationType,
  type DcimConsolePort,
  type DcimConsoleServerPort,
  type DcimFrontPort,
  type DcimPowerOutlet,
  type DcimPowerPort,
  type DcimRearPort,
  type TagObjectTypeValue,
} from '@repo/api-client';
import { PORT_TYPE_OPTIONS } from '@repo/domain-ui/components/port-types';
import {
  FEED_LEG_PHASE_OPTIONS,
  FEED_SIDE_OPTIONS,
  FeedSideBadge,
  optionLabel,
  POWER_OUTLET_TYPE_OPTIONS,
  POWER_PORT_TYPE_OPTIONS,
  wattsLabel,
} from '@repo/domain-ui/components/power';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { keepPreviousData, type QueryClient } from '@tanstack/react-query';
import { linkOptions, type LinkOptions } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, type EntityKind } from '~/components/entity-chip';
import { tsr } from '~/lib/api';
import { enumOptions } from '~/lib/enum-options';
import { RearPortFrontPorts } from './rear-port-front-ports';

export type PortKind = 'console' | 'consoleServer' | 'powerPort' | 'powerOutlet' | 'frontPort' | 'rearPort';

interface PortRowByKind {
  console: DcimConsolePort;
  consoleServer: DcimConsoleServerPort;
  powerPort: DcimPowerPort;
  powerOutlet: DcimPowerOutlet;
  frontPort: DcimFrontPort;
  rearPort: DcimRearPort;
}

export type PortRow<K extends PortKind = PortKind> = PortRowByKind[K];

/** The read fields every port kind shares; the shared list, panel and detail render only these. */
export type BasePortRow = Pick<
  DcimConsolePort,
  | 'id'
  | 'name'
  | 'description'
  | 'deviceId'
  | 'device'
  | 'tags'
  | 'cable'
  | 'connectedEndpoint'
  | 'pathStatus'
  | 'occupied'
  | 'createdAt'
  | 'updatedAt'
>;

/** List query as the client sends it; enum filters stay strings until the kind narrows them to its own schema. */
export type PortListQuery = Omit<z.input<typeof DcimConsolePortListQuerySchema>, 'type'> & {
  type?: string;
  feedSide?: string;
  feedLegPhase?: string;
  rearPortId?: string;
};

function sharedQuery({
  type: _type,
  feedSide: _feedSide,
  feedLegPhase: _feedLegPhase,
  rearPortId: _rearPortId,
  ...query
}: PortListQuery) {
  return query;
}

type Option = { value: string; label: string };

export const CONSOLE_PORT_TYPE_OPTIONS = enumOptions(DcimConsolePortTypeSchema, {
  DE9: 'DE-9',
  RJ45: 'RJ-45',
  USB_MINI: 'USB Mini',
});

export function consolePortTypeLabel(type: DcimConsolePort['type']): string | null {
  return optionLabel(CONSOLE_PORT_TYPE_OPTIONS, type);
}

export function portSpeedLabel(speed: number | null): string | null {
  return speed === null ? null : `${speed.toLocaleString()} bps`;
}

export interface ExtraPortFilter {
  name: 'feedSide' | 'feedLegPhase';
  allLabel: string;
  options: Option[];
}

export interface PortPage<Row> {
  rows: Row[];
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number } | undefined;
  isPending: boolean;
  isLoading: boolean;
  isFetching: boolean;
}

export interface PortItem<Row> {
  item: Row | null;
  isPending: boolean;
}

export interface PortKindConfig<Row extends BasePortRow> {
  label: string;
  plural: string;
  entityKind: EntityKind;
  terminationType: DcimCableTerminationType;
  tagObjectType: TagObjectTypeValue;
  typeOptions: Option[];
  extraFilters?: ExtraPortFilter[];
  /** Kind-specific columns, shown between the device and the cable. */
  columns: ServerColumnDef<Row>[];
  /** Kind-specific summary rows of the port card and the side panel. */
  fields(row: Row): ReactNode;
  /** Kind-specific cards under the port and connection cards on the detail page. */
  detailExtras?(row: Row): ReactNode;
  listKey: string;
  itemKey: string;
  useList(query: PortListQuery): PortPage<Row>;
  useItem(id: string): PortItem<Row>;
  /** Route loader: fills the same cache entry `useItem` reads, so the page renders without a second fetch. */
  loadItem(queryClient: QueryClient, id: string): Promise<Row>;
  detail(id: string): LinkOptions;
  edit(id: string): LinkOptions;
  remove(id: string): LinkOptions;
}

const typeColumn = <Row extends { type: string | null }>(options: Option[]): ServerColumnDef<Row> => ({
  id: 'type',
  accessorKey: 'type',
  header: 'Type',
  sortField: 'type',
  size: 100,
  cell: ({ row }) => optionLabel(options, row.original.type) ?? <EmptyCell />,
});

const feedColumn = <Row extends { feedSide: DcimPowerPort['feedSide'] }>(): ServerColumnDef<Row> => ({
  id: 'feedSide',
  header: 'Feed',
  size: 90,
  cell: ({ row }) => (row.original.feedSide ? <FeedSideBadge side={row.original.feedSide} /> : <EmptyCell />),
});

const consoleColumns = <Row extends DcimConsolePort | DcimConsoleServerPort>(): ServerColumnDef<Row>[] => [
  typeColumn(CONSOLE_PORT_TYPE_OPTIONS),
  {
    id: 'speed',
    accessorKey: 'speed',
    header: 'Speed',
    sortField: 'speed',
    size: 100,
    breakpoint: 'tablet',
    cell: ({ row }) => portSpeedLabel(row.original.speed) ?? <EmptyCell />,
  },
];

const consoleFields = (port: DcimConsolePort | DcimConsoleServerPort) => (
  <>
    <SummaryRow label="Type">{consolePortTypeLabel(port.type)}</SummaryRow>
    <SummaryRow label="Speed">{portSpeedLabel(port.speed)}</SummaryRow>
  </>
);

const feedFilter: ExtraPortFilter = { name: 'feedSide', allLabel: 'All feeds', options: FEED_SIDE_OPTIONS };

const CONSOLE_KEYS = { listKey: 'dcim-console-ports', itemKey: 'dcim-console-port' } as const;
const CONSOLE_SERVER_KEYS = { listKey: 'dcim-console-server-ports', itemKey: 'dcim-console-server-port' } as const;
const POWER_PORT_KEYS = { listKey: 'dcim-power-ports', itemKey: 'dcim-power-port' } as const;
const POWER_OUTLET_KEYS = { listKey: 'dcim-power-outlets', itemKey: 'dcim-power-outlet' } as const;
const FRONT_PORT_KEYS = { listKey: 'dcim-front-ports', itemKey: 'dcim-front-port' } as const;
const REAR_PORT_KEYS = { listKey: 'dcim-rear-ports', itemKey: 'dcim-rear-port' } as const;

export const PORT_KINDS: { [K in PortKind]: PortKindConfig<PortRow<K>> } = {
  console: {
    label: 'Console port',
    plural: 'Console ports',
    entityKind: 'consolePort',
    terminationType: 'CONSOLE_PORT',
    tagObjectType: 'CONSOLE_PORT',
    typeOptions: CONSOLE_PORT_TYPE_OPTIONS,
    columns: consoleColumns(),
    fields: consoleFields,
    ...CONSOLE_KEYS,
    useList: (query) => {
      const result = tsr.listDcimConsolePorts.useQuery({
        queryKey: [CONSOLE_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimConsolePortListQuerySchema.shape.type.safeParse(query.type).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimConsolePort.useQuery({
        queryKey: [CONSOLE_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [CONSOLE_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimConsolePort.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load console port');
      return response.body;
    },
    detail: (portId) => linkOptions({ to: '/dcim/console-ports/$portId', params: { portId } }),
    edit: (portId) => linkOptions({ to: '/dcim/console-ports/$portId/edit', params: { portId } }),
    remove: (portId) => linkOptions({ to: '/dcim/console-ports/$portId/delete', params: { portId } }),
  },
  consoleServer: {
    label: 'Console server port',
    plural: 'Console server ports',
    entityKind: 'consoleServerPort',
    terminationType: 'CONSOLE_SERVER_PORT',
    tagObjectType: 'CONSOLE_SERVER_PORT',
    typeOptions: CONSOLE_PORT_TYPE_OPTIONS,
    columns: consoleColumns(),
    fields: consoleFields,
    ...CONSOLE_SERVER_KEYS,
    useList: (query) => {
      const result = tsr.listDcimConsoleServerPorts.useQuery({
        queryKey: [CONSOLE_SERVER_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimConsoleServerPortListQuerySchema.shape.type.safeParse(query.type).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimConsoleServerPort.useQuery({
        queryKey: [CONSOLE_SERVER_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [CONSOLE_SERVER_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimConsoleServerPort.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load console server port');
      return response.body;
    },
    detail: (portId) => linkOptions({ to: '/dcim/console-server-ports/$portId', params: { portId } }),
    edit: (portId) => linkOptions({ to: '/dcim/console-server-ports/$portId/edit', params: { portId } }),
    remove: (portId) => linkOptions({ to: '/dcim/console-server-ports/$portId/delete', params: { portId } }),
  },
  powerPort: {
    label: 'Power port',
    plural: 'Power ports',
    entityKind: 'powerPort',
    terminationType: 'POWER_PORT',
    tagObjectType: 'POWER_PORT',
    typeOptions: POWER_PORT_TYPE_OPTIONS,
    extraFilters: [feedFilter],
    columns: [
      typeColumn(POWER_PORT_TYPE_OPTIONS),
      {
        id: 'maximumDraw',
        accessorKey: 'maximumDraw',
        header: 'Max draw',
        sortField: 'maximumDraw',
        size: 100,
        breakpoint: 'tablet',
        cell: ({ row }) => wattsLabel(row.original.maximumDraw) ?? <EmptyCell />,
      },
      {
        id: 'allocatedDraw',
        accessorKey: 'allocatedDraw',
        header: 'Allocated draw',
        sortField: 'allocatedDraw',
        size: 120,
        breakpoint: 'tablet',
        cell: ({ row }) => wattsLabel(row.original.allocatedDraw) ?? <EmptyCell />,
      },
      feedColumn(),
    ],
    fields: (port) => (
      <>
        <SummaryRow label="Type">{optionLabel(POWER_PORT_TYPE_OPTIONS, port.type)}</SummaryRow>
        <SummaryRow label="Maximum draw">{wattsLabel(port.maximumDraw)}</SummaryRow>
        <SummaryRow label="Allocated draw">{wattsLabel(port.allocatedDraw)}</SummaryRow>
        <SummaryRow label="Feed side">{port.feedSide && <FeedSideBadge side={port.feedSide} />}</SummaryRow>
      </>
    ),
    ...POWER_PORT_KEYS,
    useList: (query) => {
      const result = tsr.listDcimPowerPorts.useQuery({
        queryKey: [POWER_PORT_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimPowerPortListQuerySchema.shape.type.safeParse(query.type).data,
            feedSide: DcimPowerPortListQuerySchema.shape.feedSide.safeParse(query.feedSide).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimPowerPort.useQuery({
        queryKey: [POWER_PORT_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [POWER_PORT_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimPowerPort.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load power port');
      return response.body;
    },
    detail: (portId) => linkOptions({ to: '/dcim/power-ports/$portId', params: { portId } }),
    edit: (portId) => linkOptions({ to: '/dcim/power-ports/$portId/edit', params: { portId } }),
    remove: (portId) => linkOptions({ to: '/dcim/power-ports/$portId/delete', params: { portId } }),
  },
  powerOutlet: {
    label: 'Power outlet',
    plural: 'Power outlets',
    entityKind: 'powerOutlet',
    terminationType: 'POWER_OUTLET',
    tagObjectType: 'POWER_OUTLET',
    typeOptions: POWER_OUTLET_TYPE_OPTIONS,
    extraFilters: [feedFilter, { name: 'feedLegPhase', allLabel: 'All feed legs', options: FEED_LEG_PHASE_OPTIONS }],
    columns: [
      typeColumn(POWER_OUTLET_TYPE_OPTIONS),
      {
        id: 'powerPort',
        header: 'Power port',
        size: 160,
        breakpoint: 'tablet',
        cell: ({ row }) => {
          const inlet = row.original.powerPort;
          return inlet ? <EntityChip kind="powerPort" id={inlet.id} label={inlet.name} /> : <EmptyCell />;
        },
      },
      feedColumn(),
      {
        id: 'feedLegPhase',
        accessorKey: 'feedLegPhase',
        header: 'Feed leg',
        sortField: 'feedLegPhase',
        size: 90,
        breakpoint: 'tablet',
        cell: ({ row }) => optionLabel(FEED_LEG_PHASE_OPTIONS, row.original.feedLegPhase) ?? <EmptyCell />,
      },
    ],
    fields: (outlet) => (
      <>
        <SummaryRow label="Type">{optionLabel(POWER_OUTLET_TYPE_OPTIONS, outlet.type)}</SummaryRow>
        <SummaryRow label="Power port">
          {outlet.powerPort && <EntityChip kind="powerPort" id={outlet.powerPort.id} label={outlet.powerPort.name} />}
        </SummaryRow>
        <SummaryRow label="Feed leg">{optionLabel(FEED_LEG_PHASE_OPTIONS, outlet.feedLegPhase)}</SummaryRow>
        <SummaryRow label="Feed side">{outlet.feedSide && <FeedSideBadge side={outlet.feedSide} />}</SummaryRow>
      </>
    ),
    ...POWER_OUTLET_KEYS,
    useList: (query) => {
      const result = tsr.listDcimPowerOutlets.useQuery({
        queryKey: [POWER_OUTLET_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimPowerOutletListQuerySchema.shape.type.safeParse(query.type).data,
            feedSide: DcimPowerOutletListQuerySchema.shape.feedSide.safeParse(query.feedSide).data,
            feedLegPhase: DcimPowerOutletListQuerySchema.shape.feedLegPhase.safeParse(query.feedLegPhase).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimPowerOutlet.useQuery({
        queryKey: [POWER_OUTLET_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [POWER_OUTLET_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimPowerOutlet.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load power outlet');
      return response.body;
    },
    detail: (outletId) => linkOptions({ to: '/dcim/power-outlets/$outletId', params: { outletId } }),
    edit: (outletId) => linkOptions({ to: '/dcim/power-outlets/$outletId/edit', params: { outletId } }),
    remove: (outletId) => linkOptions({ to: '/dcim/power-outlets/$outletId/delete', params: { outletId } }),
  },
  frontPort: {
    label: 'Front port',
    plural: 'Front ports',
    entityKind: 'frontPort',
    terminationType: 'FRONT_PORT',
    tagObjectType: 'FRONT_PORT',
    typeOptions: PORT_TYPE_OPTIONS,
    columns: [
      typeColumn(PORT_TYPE_OPTIONS),
      {
        id: 'rearPort',
        header: 'Rear port',
        size: 140,
        cell: ({ row }) => (
          <EntityChip kind="rearPort" id={row.original.rearPort.id} label={row.original.rearPort.name} />
        ),
      },
      {
        id: 'rearPortPosition',
        accessorKey: 'rearPortPosition',
        header: 'Position',
        sortField: 'rearPortPosition',
        size: 90,
        breakpoint: 'tablet',
      },
    ],
    fields: (port) => (
      <>
        <SummaryRow label="Type">{optionLabel(PORT_TYPE_OPTIONS, port.type)}</SummaryRow>
        <SummaryRow label="Rear port">
          <EntityChip kind="rearPort" id={port.rearPort.id} label={port.rearPort.name} />
        </SummaryRow>
        <SummaryRow label="Rear port position">{`${port.rearPortPosition} of ${port.rearPort.positions}`}</SummaryRow>
      </>
    ),
    ...FRONT_PORT_KEYS,
    useList: (query) => {
      const result = tsr.listDcimFrontPorts.useQuery({
        queryKey: [FRONT_PORT_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimFrontPortListQuerySchema.shape.type.safeParse(query.type).data,
            rearPortId: DcimFrontPortListQuerySchema.shape.rearPortId.safeParse(query.rearPortId).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimFrontPort.useQuery({
        queryKey: [FRONT_PORT_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [FRONT_PORT_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimFrontPort.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load front port');
      return response.body;
    },
    detail: (portId) => linkOptions({ to: '/dcim/front-ports/$portId', params: { portId } }),
    edit: (portId) => linkOptions({ to: '/dcim/front-ports/$portId/edit', params: { portId } }),
    remove: (portId) => linkOptions({ to: '/dcim/front-ports/$portId/delete', params: { portId } }),
  },
  rearPort: {
    label: 'Rear port',
    plural: 'Rear ports',
    entityKind: 'rearPort',
    terminationType: 'REAR_PORT',
    tagObjectType: 'REAR_PORT',
    typeOptions: PORT_TYPE_OPTIONS,
    columns: [
      typeColumn(PORT_TYPE_OPTIONS),
      {
        id: 'positions',
        accessorKey: 'positions',
        header: 'Positions',
        sortField: 'positions',
        size: 90,
        breakpoint: 'tablet',
      },
      {
        id: 'frontPorts',
        header: 'Front ports',
        size: 100,
        breakpoint: 'tablet',
        cell: ({ row }) => row.original.frontPorts.length,
      },
    ],
    fields: (port) => (
      <>
        <SummaryRow label="Type">{optionLabel(PORT_TYPE_OPTIONS, port.type)}</SummaryRow>
        <SummaryRow label="Positions">{port.positions}</SummaryRow>
        <SummaryRow label="Front ports">{port.frontPorts.length}</SummaryRow>
      </>
    ),
    detailExtras: (port) => <RearPortFrontPorts rearPortId={port.id} />,
    ...REAR_PORT_KEYS,
    useList: (query) => {
      const result = tsr.listDcimRearPorts.useQuery({
        queryKey: [REAR_PORT_KEYS.listKey, query],
        queryData: {
          query: {
            ...sharedQuery(query),
            type: DcimRearPortListQuerySchema.shape.type.safeParse(query.type).data,
          },
        },
        placeholderData: keepPreviousData,
      });
      const body = result.data?.status === 200 ? result.data.body : undefined;
      return { ...result, rows: body?.data ?? [], meta: body?.meta };
    },
    useItem: (id) => {
      const { data, isPending } = tsr.getDcimRearPort.useQuery({
        queryKey: [REAR_PORT_KEYS.itemKey, id],
        queryData: { params: { id } },
      });
      return { item: data?.status === 200 ? data.body : null, isPending };
    },
    loadItem: async (queryClient, id) => {
      const response = await queryClient.fetchQuery({
        queryKey: [REAR_PORT_KEYS.itemKey, id],
        queryFn: () => tsr.getDcimRearPort.query({ params: { id } }),
      });
      if (response.status !== 200) throw new Error('Failed to load rear port');
      return response.body;
    },
    detail: (portId) => linkOptions({ to: '/dcim/rear-ports/$portId', params: { portId } }),
    edit: (portId) => linkOptions({ to: '/dcim/rear-ports/$portId/edit', params: { portId } }),
    remove: (portId) => linkOptions({ to: '/dcim/rear-ports/$portId/delete', params: { portId } }),
  },
};
