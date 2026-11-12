import { type DcimInterface, DcimInterfaceTypeSchema } from '@repo/api-client';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Badge } from '@repo/ui/components/badge';
import { Button, buttonVariants } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Input } from '@repo/ui/components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@repo/ui/components/select';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Switch } from '@repo/ui/components/switch';
import { isFromRowControl } from '@repo/ui/components/table';
import { useCopyToClipboard } from '@repo/ui/hooks/use-copy-to-clipboard';
import { cn } from '@repo/ui/utils';
import { pickDataInterface, unwrapErrorMessage } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { useUrlPanel } from '@repo/domain-ui/hooks/use-url-panel';
import { CableCell, FarEndCell } from '~/components/connection-card';
import { EmptyCell } from '~/components/empty-cell';
import { EntityPanel } from '~/components/entity-panel';
import { AddIpPopover } from '~/components/interfaces/add-ip-form';
import { SetPrimaryIpsDialog } from '~/components/interfaces/set-primary-ips-dialog';
import { SummaryChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { hostHttpsUrl } from '~/lib/ip-utils';
import {
  type Draft,
  type NewRow,
  NONE,
  blankNewRow,
  buildPatch,
  formatSpeed,
  parseIntOrNull,
  toDraft,
  validateEdits,
} from './device-interfaces.utils';

type InterfaceIp = DcimInterface['ipAddresses'][number];

const TYPE_OPTIONS = [
  { label: '—', value: NONE },
  ...DcimInterfaceTypeSchema.options.map((value) => ({ label: value, value })),
];

const CONNECTION_COLUMNS = ['Cable', 'Far end', 'Tags'];
const ETHERNET_RELATION_COLUMNS = ['LAG', 'Parent', 'Mode', ...CONNECTION_COLUMNS];

/** Read-only relation cells after the editable ones; the bulk editor never changes them. */
function RelationCells({ iface, isEthernet }: { iface: DcimInterface; isEthernet: boolean }) {
  return (
    <>
      {isEthernet && (
        <>
          <td className="py-2 pr-4">
            <SummaryChip kind="interface" summary={iface.lag} />
          </td>
          <td className="py-2 pr-4">
            <SummaryChip kind="interface" summary={iface.parent} />
          </td>
          <td className="py-2 pr-4 text-xs">{iface.mode ?? <EmptyCell />}</td>
        </>
      )}
      <td className="py-2 pr-4">
        <CableCell connection={iface} />
      </td>
      <td className="py-2 pr-4">
        <FarEndCell connection={iface} />
      </td>
      <td className="py-2 pr-4">
        <TagChips tags={iface.tags} />
      </td>
    </>
  );
}

function interfacesQueryKey(deviceId: string) {
  return ['device-interfaces', deviceId];
}

interface DeviceInterfacesProps {
  deviceId: string;
  description?: string;
  emptyDescription?: string;
}

export function DeviceInterfaces({ deviceId, description, emptyDescription }: DeviceInterfacesProps) {
  const panel = useUrlPanel();
  const { data, isPending } = tsr.listDeviceInterfaces.useQuery({
    queryKey: interfacesQueryKey(deviceId),
    queryData: { params: { deviceId } },
  });

  if (isPending) {
    return (
      <Card>
        <CardContent className="space-y-3 pt-6">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </CardContent>
      </Card>
    );
  }

  // Only error when there's no usable data. TanStack Query can flag isError on a background refetch
  // failure while `data` still holds the last good response — don't wipe the table/editor for that.
  if (!data || data.status !== 200) {
    return (
      <Card>
        <CardContent className="pt-6">
          <p className="text-destructive text-center text-sm">Failed to load interfaces. Please try again.</p>
        </CardContent>
      </Card>
    );
  }
  const interfaces = data.body;

  const isInfiniBand = (i: DcimInterface) => i.linkType === 'INFINIBAND' || (!!i.guid && i.linkType !== 'ETHERNET');
  const ethInterfaces = interfaces.filter((i) => !isInfiniBand(i));
  const ibInterfaces = interfaces.filter(isInfiniBand);

  return (
    <div className="space-y-6">
      <InterfaceTable
        variant="ethernet"
        interfaces={ethInterfaces}
        allInterfaces={interfaces}
        deviceId={deviceId}
        description={description}
        emptyDescription={emptyDescription}
        onOpen={panel.openPanel}
      />
      {ibInterfaces.length > 0 && (
        <InterfaceTable
          variant="infiniband"
          interfaces={ibInterfaces}
          allInterfaces={interfaces}
          deviceId={deviceId}
          onOpen={panel.openPanel}
        />
      )}
      <EntityPanel
        kind="interface"
        id={panel.panelId}
        onClose={panel.closePanel}
        onStep={(delta) => panel.stepPanel([...ethInterfaces, ...ibInterfaces], delta)}
      />
    </div>
  );
}

function InterfaceTable({
  variant,
  interfaces,
  allInterfaces,
  deviceId,
  description,
  emptyDescription,
  onOpen,
}: {
  variant: 'ethernet' | 'infiniband';
  interfaces: DcimInterface[];
  allInterfaces: DcimInterface[];
  deviceId: string;
  description?: string;
  emptyDescription?: string;
  onOpen: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can('dcim', 'update');
  const canSetPrimaryIps = can('device', 'update');
  const canAssignIp = can('ipam', 'create');
  const canUnassignIp = can('ipam', 'update');
  const pxe = pickDataInterface(allInterfaces);
  const pxeInterfaceId = pxe?.iface.id;
  const pxeReason = pxe?.tier === 'address' ? 'PXE: holds an IP address' : 'PXE: first data interface by name';

  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [markedDelete, setMarkedDelete] = useState<Set<string>>(new Set());
  const [newRows, setNewRows] = useState<NewRow[]>([]);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const bulkMutation = tsr.bulkUpdateDeviceInterfaces.useMutation();
  const isBusy = bulkMutation.isPending;

  const start = (withRow = false) => {
    setBulkError(null);
    setDrafts(Object.fromEntries(interfaces.map((i) => [i.id, toDraft(i)])));
    setMarkedDelete(new Set());
    setNewRows(withRow ? [blankNewRow()] : []);
    setEditing(true);
  };
  const cancel = () => {
    setBulkError(null);
    setDrafts({});
    setMarkedDelete(new Set());
    setNewRows([]);
    setEditing(false);
  };
  const setField = (id: string, patch: Partial<Draft>) =>
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const toggleDelete = (id: string) =>
    setMarkedDelete((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const addRow = () => (editing ? setNewRows((prev) => [...prev, blankNewRow()]) : start(true));
  const setNewField = (tempId: string, patch: Partial<Draft>) =>
    setNewRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  const removeNewRow = (tempId: string) => setNewRows((prev) => prev.filter((r) => r.tempId !== tempId));

  const validation = editing
    ? validateEdits({ interfaces, allInterfaces, drafts, newRows, markedDelete })
    : { byId: {}, byTempId: {}, hasErrors: false };

  const save = async () => {
    if (validation.hasErrors) return;
    const updates = interfaces
      .filter((i) => !markedDelete.has(i.id) && drafts[i.id] != null)
      .map((i) => ({ id: i.id, body: buildPatch(i, drafts[i.id]!) }))
      .filter((c) => Object.keys(c.body).length > 0)
      .map((c) => ({ id: c.id, ...c.body }));
    const creates = newRows
      .filter((r) => r.name.trim() !== '')
      .map((r) => ({
        name: r.name.trim(),
        type: r.type === NONE ? undefined : DcimInterfaceTypeSchema.parse(r.type),
        macAddress: r.macAddress.trim() || undefined,
        speed: parseIntOrNull(r.speed) ?? undefined,
        mtu: parseIntOrNull(r.mtu) ?? undefined,
        enabled: r.enabled,
        markConnected: r.markConnected,
      }));
    const deletes = [...markedDelete];
    if (updates.length === 0 && creates.length === 0 && deletes.length === 0) {
      cancel();
      return;
    }
    // The server rolls the whole batch back on any failure, so only clear drafts and leave edit mode
    // on SUCCESS — a 4xx/5xx applied nothing and the operator's in-progress edits stay for retry.
    setBulkError(null); // clear a prior attempt's error so it doesn't linger during this retry
    let result;
    try {
      result = await bulkMutation.mutateAsync({ params: { deviceId }, body: { deletes, updates, creates } });
    } catch (error) {
      // Thrown only for unknown statuses / network failures — ts-rest resolves known 4xx below.
      setBulkError(unwrapErrorMessage(error, 'Failed to save interfaces'));
      return;
    }
    // ts-rest resolves contract error statuses (400/404/401/403) instead of throwing, so a non-204
    // result is a failed apply — surface it rather than wiping the operator's edits.
    if (result.status !== 204) {
      setBulkError(unwrapErrorMessage(result, 'Failed to save interfaces'));
      return;
    }
    await queryClient.invalidateQueries({ queryKey: interfacesQueryKey(deviceId) });
    cancel();
  };

  const isEthernet = variant === 'ethernet';
  const title = isEthernet ? 'Network Interfaces' : 'InfiniBand / RDMA';
  const cardDescription = isEthernet
    ? (description ?? `${interfaces.length} interface${interfaces.length !== 1 ? 's' : ''}`)
    : `${interfaces.length} port${interfaces.length !== 1 ? 's' : ''} — ${interfaces.filter((i) => i.enabled).length} active`;

  const columnCount = isEthernet ? 9 + ETHERNET_RELATION_COLUMNS.length : 9 + CONNECTION_COLUMNS.length;

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between">
        <div className="space-y-1">
          <CardTitle>{title}</CardTitle>
          <CardDescription>{cardDescription}</CardDescription>
        </div>
        <div className="flex gap-2">
          {!editing && isEthernet && canSetPrimaryIps && (
            <SetPrimaryIpsDialog deviceId={deviceId} interfaces={allInterfaces} />
          )}
          {canEdit &&
            (editing ? (
              <>
                <Button variant="outline" size="sm" onClick={cancel} disabled={isBusy}>
                  Cancel
                </Button>
                <Button size="sm" onClick={save} disabled={isBusy || validation.hasErrors}>
                  {isBusy ? 'Saving...' : 'Save'}
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={() => start()}>
                <Pencil className="size-3" />
                &nbsp;Edit
              </Button>
            ))}
        </div>
      </CardHeader>
      {bulkError && (
        <div className="px-6 pb-2">
          <span className="text-destructive text-xs">{bulkError}</span>
        </div>
      )}
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-border-dim border-b text-left">
                {isEthernet ? (
                  <>
                    <th className="pr-4 pb-2 font-medium">Name</th>
                    <th className="pr-4 pb-2 font-medium">Type</th>
                    <th className="pr-4 pb-2 font-medium">MAC</th>
                    <th className="pr-4 pb-2 font-medium">Speed</th>
                    <th className="pr-4 pb-2 font-medium">MTU</th>
                    <th className="pr-4 pb-2 font-medium">IPs</th>
                    <th className="pr-4 pb-2 font-medium">Status</th>
                    <th className="pr-4 pb-2 font-medium">Connected</th>
                    <th className="pr-4 pb-2 font-medium">LLDP Neighbor</th>
                    {ETHERNET_RELATION_COLUMNS.map((label) => (
                      <th key={label} className="pr-4 pb-2 font-medium">
                        {label}
                      </th>
                    ))}
                  </>
                ) : (
                  <>
                    <th className="pr-4 pb-2 font-medium">Port</th>
                    <th className="pr-4 pb-2 font-medium">Link Type</th>
                    <th className="pr-4 pb-2 font-medium">Max Speed</th>
                    <th className="pr-4 pb-2 font-medium">GUID</th>
                    <th className="pr-4 pb-2 font-medium">MTU</th>
                    <th className="pr-4 pb-2 font-medium">IPs</th>
                    <th className="pr-4 pb-2 font-medium">State</th>
                    <th className="pr-4 pb-2 font-medium">Status</th>
                    <th className="pr-4 pb-2 font-medium">Connected</th>
                    {CONNECTION_COLUMNS.map((label) => (
                      <th key={label} className="pr-4 pb-2 font-medium">
                        {label}
                      </th>
                    ))}
                  </>
                )}
                {editing && <th className="pb-2" />}
              </tr>
            </thead>
            <tbody>
              {interfaces.map((iface) => {
                const d = drafts[iface.id];
                const marked = markedDelete.has(iface.id);
                const rowErrors = validation.byId[iface.id];
                return (
                  <tr
                    key={iface.id}
                    className={cn(
                      'border-border-dim border-b align-middle last:border-b-0',
                      !editing && 'hover:bg-muted/50 cursor-pointer',
                      marked && 'text-muted-foreground line-through opacity-60',
                    )}
                    onClick={(e) => {
                      // Portalled popovers and dialogs bubble React clicks through the row without being inside it.
                      if (editing || isFromRowControl(e.target)) return;
                      if (e.target instanceof Node && e.currentTarget.contains(e.target)) onOpen(iface.id);
                    }}
                  >
                    <td className="py-2 pr-4">
                      {editing ? (
                        <CellInput
                          value={d.name}
                          onChange={(v) => setField(iface.id, { name: v })}
                          error={rowErrors?.name}
                          mono
                        />
                      ) : (
                        <span className="inline-flex items-center font-mono text-xs">
                          {iface.name}
                          {iface.mgmtOnly && (
                            <Badge variant="outline" className="ml-2 text-xs">
                              MGMT
                            </Badge>
                          )}
                          {iface.id === pxeInterfaceId && (
                            <Badge variant="outline" className="ml-2 text-xs" title={pxeReason}>
                              PXE
                            </Badge>
                          )}
                        </span>
                      )}
                    </td>

                    {isEthernet && (
                      <td className="py-2 pr-4">
                        {editing ? (
                          <CellSelect
                            value={d.type}
                            onChange={(v) => setField(iface.id, { type: v })}
                            options={TYPE_OPTIONS}
                          />
                        ) : (
                          <span className="text-muted-foreground text-xs">{iface.type || '--'}</span>
                        )}
                      </td>
                    )}

                    {!isEthernet && (
                      <td className="py-2 pr-4">
                        <Badge variant={iface.linkType === 'INFINIBAND' ? 'default' : 'secondary'}>
                          {iface.linkType || iface.type || '--'}
                        </Badge>
                      </td>
                    )}
                    {!isEthernet && (
                      <td className="py-2 pr-4">{iface.maxSpeedGbps ? `${iface.maxSpeedGbps} Gbps` : '--'}</td>
                    )}
                    {!isEthernet && <td className="py-2 pr-4 font-mono text-xs">{iface.guid || '--'}</td>}

                    {isEthernet && (
                      <td className="py-2 pr-4">
                        {editing ? (
                          <CellInput
                            value={d.macAddress}
                            onChange={(v) => setField(iface.id, { macAddress: v })}
                            error={rowErrors?.macAddress}
                            mono
                          />
                        ) : (
                          <span className="font-mono text-xs">{iface.macAddress || '--'}</span>
                        )}
                      </td>
                    )}

                    {isEthernet && (
                      <td className="py-2 pr-4">
                        {editing ? (
                          <CellInput
                            value={d.speed}
                            onChange={(v) => setField(iface.id, { speed: v })}
                            error={rowErrors?.speed}
                            type="number"
                          />
                        ) : (
                          formatSpeed(iface.speed)
                        )}
                      </td>
                    )}

                    <td className="py-2 pr-4">
                      {editing ? (
                        <CellInput
                          value={d.mtu}
                          onChange={(v) => setField(iface.id, { mtu: v })}
                          error={rowErrors?.mtu}
                          type="number"
                        />
                      ) : (
                        (iface.mtu ?? '--')
                      )}
                    </td>

                    <td className="py-2 pr-4">
                      <IpCell
                        iface={iface}
                        editing={editing}
                        deviceId={deviceId}
                        canAssign={canAssignIp}
                        canUnassign={canUnassignIp}
                      />
                    </td>

                    {!isEthernet && <td className="py-2 pr-4 text-xs">{iface.portState || '--'}</td>}

                    <td className="py-2 pr-4">
                      {editing ? (
                        <Switch checked={d.enabled} onCheckedChange={(c) => setField(iface.id, { enabled: c })} />
                      ) : (
                        <Badge variant={iface.enabled ? 'default' : 'secondary'}>{iface.enabled ? 'Up' : 'Down'}</Badge>
                      )}
                    </td>

                    <td className="py-2 pr-4">
                      {editing ? (
                        <Switch
                          checked={d.markConnected}
                          onCheckedChange={(c) => setField(iface.id, { markConnected: c })}
                        />
                      ) : iface.markConnected ? (
                        <Badge variant="outline" className="text-xs">
                          yes
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">--</span>
                      )}
                    </td>

                    {isEthernet && (
                      <td className="py-2 pr-4">
                        {iface.lldpNeighborName ? (
                          <span className="text-xs">
                            {iface.lldpNeighborName}
                            {iface.lldpNeighborPort && (
                              <span className="text-muted-foreground"> port {iface.lldpNeighborPort}</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">--</span>
                        )}
                      </td>
                    )}

                    <RelationCells iface={iface} isEthernet={isEthernet} />

                    {editing && (
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => toggleDelete(iface.id)}
                          className="text-muted-foreground hover:text-destructive"
                          aria-label={marked ? 'Restore interface' : 'Delete interface'}
                        >
                          {marked ? <RotateCcw className="size-3.5" /> : <Trash2 className="size-3.5" />}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}

              {editing &&
                newRows.map((r) => {
                  const newErrors = validation.byTempId[r.tempId];
                  const dash = <span className="text-muted-foreground">--</span>;
                  return (
                    <tr key={r.tempId} className="border-border-dim bg-muted/30 border-b align-middle">
                      <td className="py-2 pr-4">
                        <CellInput
                          value={r.name}
                          onChange={(v) => setNewField(r.tempId, { name: v })}
                          error={newErrors?.name}
                          placeholder={isEthernet ? 'eth0' : 'ib0'}
                          mono
                        />
                      </td>

                      {isEthernet ? (
                        <td className="py-2 pr-4">
                          <CellSelect
                            value={r.type}
                            onChange={(v) => setNewField(r.tempId, { type: v })}
                            options={TYPE_OPTIONS}
                          />
                        </td>
                      ) : (
                        <td className="py-2 pr-4">{dash}</td>
                      )}

                      {!isEthernet && <td className="py-2 pr-4">{dash}</td>}
                      {!isEthernet && <td className="py-2 pr-4">{dash}</td>}

                      {isEthernet && (
                        <td className="py-2 pr-4">
                          <CellInput
                            value={r.macAddress}
                            onChange={(v) => setNewField(r.tempId, { macAddress: v })}
                            error={newErrors?.macAddress}
                            placeholder="MAC"
                            mono
                          />
                        </td>
                      )}

                      {isEthernet && (
                        <td className="py-2 pr-4">
                          <CellInput
                            value={r.speed}
                            onChange={(v) => setNewField(r.tempId, { speed: v })}
                            error={newErrors?.speed}
                            placeholder="speed"
                            type="number"
                          />
                        </td>
                      )}

                      <td className="py-2 pr-4">
                        <CellInput
                          value={r.mtu}
                          onChange={(v) => setNewField(r.tempId, { mtu: v })}
                          error={newErrors?.mtu}
                          placeholder="MTU"
                          type="number"
                        />
                      </td>

                      <td className="py-2 pr-4">{dash}</td>

                      {!isEthernet && <td className="py-2 pr-4">{dash}</td>}

                      <td className="py-2 pr-4">
                        <Switch checked={r.enabled} onCheckedChange={(c) => setNewField(r.tempId, { enabled: c })} />
                      </td>

                      <td className="py-2 pr-4">
                        <Switch
                          checked={r.markConnected}
                          onCheckedChange={(c) => setNewField(r.tempId, { markConnected: c })}
                        />
                      </td>

                      {isEthernet && <td className="py-2 pr-4">{dash}</td>}

                      {(isEthernet ? ETHERNET_RELATION_COLUMNS : CONNECTION_COLUMNS).map((label) => (
                        <td key={label} className="py-2 pr-4">
                          {dash}
                        </td>
                      ))}

                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => removeNewRow(r.tempId)}
                          className="text-muted-foreground hover:text-destructive"
                          aria-label="Discard new interface"
                        >
                          <X className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}

              {interfaces.length === 0 && newRows.length === 0 && (
                <tr>
                  <td colSpan={columnCount + (editing ? 1 : 0)} className="text-muted-foreground py-6 text-center">
                    {editing
                      ? 'No interfaces — use “Add interface” below.'
                      : (emptyDescription ?? 'No interfaces found for this device.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {canEdit && (
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={addRow} disabled={isBusy}>
            <Plus className="size-3" />
            &nbsp;Add interface
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

// ── in-cell editing primitives ─────────────────────────────────────────────

function CellInput({
  value,
  onChange,
  type = 'text',
  mono = false,
  placeholder,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  type?: 'text' | 'number';
  mono?: boolean;
  placeholder?: string;
  error?: string;
}) {
  return (
    <Input
      type={type}
      value={value}
      placeholder={placeholder}
      aria-invalid={error ? true : undefined}
      title={error}
      onChange={(e) => onChange(e.target.value)}
      className={mono ? 'h-8 font-mono text-xs' : 'h-8 text-xs'}
    />
  );
}

function CellSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { label: string; value: string }[];
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="w-max">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ── IP cell: badges in view mode; remove + add while editing ────────────────

function IpCell({
  iface,
  editing,
  deviceId,
  canAssign,
  canUnassign,
}: {
  iface: DcimInterface;
  editing: boolean;
  deviceId: string;
  canAssign: boolean;
  canUnassign: boolean;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { copy } = useCopyToClipboard();
  const [unassignError, setUnassignError] = useState<string | null>(null);
  const unassignMutation = tsr.updateIpAddress.useMutation();

  const [confirmIp, setConfirmIp] = useState<InterfaceIp | null>(null);

  // Clear a stale unassign error when leaving edit mode, so it doesn't linger in the read-only view
  // or into the next edit session.
  useEffect(() => {
    if (!editing) setUnassignError(null);
  }, [editing]);

  const onUnassign = async (ip: InterfaceIp) => {
    setUnassignError(null);
    setConfirmIp(null);
    let result;
    try {
      result = await unassignMutation.mutateAsync({ params: { id: ip.id }, body: { interfaceId: null } });
    } catch (error) {
      setUnassignError(`Failed to unassign ${ip.address}: ${unwrapErrorMessage(error, 'unknown error')}`);
      return;
    }
    // ts-rest resolves contract error statuses instead of throwing, so a non-200 is a failed unassign.
    if (result.status !== 200) {
      setUnassignError(`Failed to unassign ${ip.address}: ${unwrapErrorMessage(result, 'unknown error')}`);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: interfacesQueryKey(deviceId) });
  };

  const ips = iface.ipAddresses ?? [];
  if (ips.length === 0 && !editing) return <span className="text-muted-foreground">--</span>;

  return (
    <div className="flex flex-wrap items-center gap-1">
      {ips.map((ip) => (
        <Badge
          key={ip.id}
          variant="outline"
          className="gap-1 font-mono text-xs"
          onClick={(e) => {
            if (editing) return;
            e.stopPropagation();
            // the second click of a double-click belongs to onDoubleClick
            if (e.detail > 1) return;
            if (e.ctrlKey || e.metaKey) {
              window.open(hostHttpsUrl(ip.address), '_blank', 'noopener,noreferrer');
              return;
            }
            void copy(ip.address).then((ok) => {
              if (ok) toast.success(`Copied ${ip.address}`);
            });
          }}
          onDoubleClick={() => {
            if (editing) return;
            const { href } = router.buildLocation({
              to: '/ipam/ip-addresses/$ipAddressId',
              params: { ipAddressId: ip.id },
            });
            window.open(href, '_blank', 'noopener,noreferrer');
          }}
        >
          {ip.address}
          {editing && canUnassign && (
            <button
              type="button"
              onClick={() => setConfirmIp(ip)}
              disabled={unassignMutation.isPending}
              className="hover:text-destructive"
              aria-label={`Unassign ${ip.address}`}
            >
              <X className="size-3" />
            </button>
          )}
        </Badge>
      ))}
      <AlertDialog open={!!confirmIp} onOpenChange={(open) => !open && setConfirmIp(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unassign IP address</AlertDialogTitle>
            <AlertDialogDescription>
              Unassign {confirmIp?.address}? This removes the IP from the interface.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={() => {
                if (confirmIp) void onUnassign(confirmIp);
              }}
              disabled={unassignMutation.isPending}
            >
              Unassign
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {editing && canAssign && (
        <AddIpPopover
          interfaceId={iface.id}
          note="IP assignments apply immediately — they are not part of Save/Cancel."
          onAssigned={() => queryClient.invalidateQueries({ queryKey: interfacesQueryKey(deviceId) })}
        >
          <Button type="button" variant="outline" size="sm" className="h-6 px-2" aria-label={`Add IP to ${iface.name}`}>
            <Plus className="size-3" />
          </Button>
        </AddIpPopover>
      )}
      {unassignError && <span className="text-destructive w-full text-xs">{unassignError}</span>}
    </div>
  );
}
