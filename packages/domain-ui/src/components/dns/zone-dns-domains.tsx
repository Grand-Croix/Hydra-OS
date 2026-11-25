import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Globe, MoreHorizontal, Pencil, Plus, Server, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import type {
  CreateDnsDomain,
  CreateDnsRecord,
  DnsDomain,
  DnsRecord,
  UpdateDnsDomain,
  UpdateDnsRecord,
} from '@repo/api-client';
import { CreateDnsDomainSchema, CreateDnsRecordSchema, UpdateDnsDomainSchema } from '@repo/api-client';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { FormInput } from '@repo/ui/form/form-input';
import { FormNumberInput } from '@repo/ui/form/form-number-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { formatShortDate } from '@repo/utils';
import { dnsKeys, useDnsApi } from './dns-api';

export function ZoneDnsDomains({ zoneId }: { zoneId: string }) {
  const api = useDnsApi();
  const [createOpen, setCreateOpen] = useState(false);
  const [deletingDomain, setDeletingDomain] = useState<DnsDomain | null>(null);
  const [editingDomain, setEditingDomain] = useState<DnsDomain | null>(null);
  const [expandedDomainId, setExpandedDomainId] = useState<string | null>(null);

  const { data: domains = [], isPending } = useQuery({
    queryKey: dnsKeys.domains(zoneId),
    queryFn: () => api.domains(zoneId),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>DNS Domains</CardTitle>
              <CardDescription>Manage forward and reverse DNS domains for this zone.</CardDescription>
            </div>
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add Domain
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : domains.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Globe className="text-muted-foreground mb-4 h-12 w-12" />
              <h3 className="text-lg font-medium">No DNS Domains</h3>
              <p className="text-muted-foreground mt-1 max-w-sm text-sm">
                Create a DNS domain to manage records for this zone.
              </p>
              <Button className="mt-4" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Add First Domain
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {domains.map((domain) => (
                  <DomainRow
                    key={domain.id}
                    domain={domain}
                    isExpanded={expandedDomainId === domain.id}
                    onToggleExpand={() => setExpandedDomainId(expandedDomainId === domain.id ? null : domain.id)}
                    onEdit={() => setEditingDomain(domain)}
                    onDelete={() => setDeletingDomain(domain)}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {expandedDomainId && (
        <DomainRecordsCard
          zoneId={zoneId}
          domainId={expandedDomainId}
          domainName={domains.find((d) => d.id === expandedDomainId)?.name ?? ''}
        />
      )}

      <CreateDomainDialog zoneId={zoneId} open={createOpen} onOpenChange={setCreateOpen} />
      {editingDomain && (
        <EditDomainDialog
          zoneId={zoneId}
          domain={editingDomain}
          onOpenChange={(open) => {
            if (!open) setEditingDomain(null);
          }}
        />
      )}

      {deletingDomain && (
        <DeleteDomainDialog
          zoneId={zoneId}
          domain={deletingDomain}
          open={true}
          onOpenChange={(open) => {
            if (!open) setDeletingDomain(null);
          }}
          onDeleted={() => {
            if (expandedDomainId === deletingDomain.id) {
              setExpandedDomainId(null);
            }
          }}
        />
      )}
    </div>
  );
}

function DomainRow({
  domain,
  isExpanded,
  onToggleExpand,
  onEdit,
  onDelete,
}: {
  domain: DnsDomain;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <TableRow className={isExpanded ? 'bg-muted/50' : 'hover:bg-muted/30 cursor-pointer'} onClick={onToggleExpand}>
      <TableCell className="font-mono font-medium">{domain.name}</TableCell>
      <TableCell>
        <Badge variant={domain.type === 'FORWARD' ? 'default' : 'secondary'}>{domain.type}</Badge>
      </TableCell>
      <TableCell className="text-muted-foreground text-sm">{formatShortDate(domain.createdAt)}</TableCell>
      <TableCell>
        <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={onEdit}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onDelete}>
                <Trash2 className="text-destructive mr-2 h-4 w-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  );
}

function CreateDomainDialog({
  zoneId,
  open,
  onOpenChange,
}: {
  zoneId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();

  const form = useForm({
    resolver: zodResolver(CreateDnsDomainSchema),
    defaultValues: { name: '', type: 'FORWARD' },
  });

  const api = useDnsApi();
  const { mutateAsync: createDomain, isPending } = useMutation({
    mutationFn: (body: CreateDnsDomain) => api.createDomain(zoneId, body),
    meta: { successMessage: 'Domain created' },
  });

  const onSubmit = form.handleSubmit(async (data) => {
    await createDomain(data);

    await queryClient.invalidateQueries({ queryKey: dnsKeys.domains(zoneId) });
    form.reset();
    onOpenChange(false);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[450px]">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Add DNS Domain</DialogTitle>
            <DialogDescription>Create a new DNS domain for this zone.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <FormInput control={form.control} name="name" label="Domain Name" placeholder="example.lan" autoFocus />
            <FormSelect
              control={form.control}
              name="type"
              label="Type"
              options={
                [
                  { label: 'Forward', value: 'FORWARD' },
                  { label: 'Reverse', value: 'REVERSE' },
                ] as const
              }
              placeholder="Select type"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending}>Create Domain</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDomainDialog({
  zoneId,
  domain,
  onOpenChange,
}: {
  zoneId: string;
  domain: DnsDomain;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm({ resolver: zodResolver(UpdateDnsDomainSchema), defaultValues: { name: domain.name } });
  const api = useDnsApi();
  const { mutateAsync: updateDomain, isPending } = useMutation({
    mutationFn: (body: UpdateDnsDomain) => api.updateDomain(zoneId, domain.id, body),
    meta: { successMessage: 'Domain updated' },
  });

  const onSubmit = form.handleSubmit(async (body) => {
    await updateDomain(body);
    await queryClient.invalidateQueries({ queryKey: dnsKeys.domains(zoneId) });
    onOpenChange(false);
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[450px]">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Edit DNS Domain</DialogTitle>
            <DialogDescription>Rename the domain. Its type is fixed once created.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <FormInput control={form.control} name="name" label="Domain Name" autoFocus />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending}>Save Changes</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDomainDialog({
  zoneId,
  domain,
  open,
  onOpenChange,
  onDeleted,
}: {
  zoneId: string;
  domain: DnsDomain;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();

  const api = useDnsApi();
  const { mutateAsync: deleteDomain, isPending } = useMutation({
    mutationFn: () => api.deleteDomain(zoneId, domain.id),
    meta: { successMessage: 'Domain deleted' },
  });

  const onDelete = async () => {
    await deleteDomain();

    await queryClient.invalidateQueries({ queryKey: dnsKeys.domains(zoneId) });
    onDeleted?.();
    onOpenChange(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Domain: {domain.name}</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to delete <strong>{domain.name}</strong> and all of its DNS records? This action
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending}>
            {isPending ? 'Deleting...' : 'Delete Domain'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DomainRecordsCard({ zoneId, domainId, domainName }: { zoneId: string; domainId: string; domainName: string }) {
  const [createRecordOpen, setCreateRecordOpen] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState<DnsRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<DnsRecord | null>(null);

  const api = useDnsApi();
  const {
    data: records = [],
    isPending,
    isError: loadFailed,
  } = useQuery({
    queryKey: dnsKeys.records(zoneId, domainId),
    queryFn: () => api.records(zoneId, domainId),
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>
              Records <span className="text-muted-foreground font-mono text-base font-normal">({domainName})</span>
            </CardTitle>
            <CardDescription>DNS records for this domain. Auto-derived records are read-only.</CardDescription>
          </div>
          <Button onClick={() => setCreateRecordOpen(true)} size="sm">
            <Plus className="mr-2 h-4 w-4" />
            Add Record
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : loadFailed ? (
          <p className="text-destructive text-sm">Failed to load records.</p>
        ) : records.length === 0 ? (
          <p className="text-muted-foreground text-sm">No DNS records for this domain.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>TTL Override</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((record) => (
                <TableRow key={record.id}>
                  <TableCell className="font-mono">{record.name}</TableCell>
                  <TableCell>
                    <Badge variant={record.type === 'A' ? 'default' : record.type === 'AAAA' ? 'secondary' : 'outline'}>
                      {record.type}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono">{record.value}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={record.source === 'AUTO' ? 'secondary' : 'outline'}>{record.source}</Badge>
                      {record.source === 'AUTO' && record.deviceId && record.deviceRole === 'Server' && (
                        <ServerLink deviceId={record.deviceId} />
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {record.ttlOverride !== null ? (
                      `${record.ttlOverride}s`
                    ) : (
                      <span className="text-muted-foreground">--</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {record.source === 'MANUAL' && (
                      <div className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => setEditingRecord(record)}>
                              <Pencil className="mr-2 h-4 w-4" />
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => setDeletingRecord(record)}>
                              <Trash2 className="text-destructive mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <CreateRecordDialog
        zoneId={zoneId}
        domainId={domainId}
        open={createRecordOpen}
        onOpenChange={setCreateRecordOpen}
      />

      {editingRecord && (
        <EditRecordDialog
          zoneId={zoneId}
          domainId={domainId}
          record={editingRecord}
          onOpenChange={(open) => {
            if (!open) setEditingRecord(null);
          }}
        />
      )}

      {deletingRecord && (
        <DeleteRecordDialog
          zoneId={zoneId}
          domainId={domainId}
          record={deletingRecord}
          open={true}
          onOpenChange={(open) => {
            if (!open) setDeletingRecord(null);
          }}
        />
      )}
    </Card>
  );
}

function CreateRecordDialog({
  zoneId,
  domainId,
  open,
  onOpenChange,
}: {
  zoneId: string;
  domainId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();

  const form = useForm({
    resolver: zodResolver(CreateDnsRecordSchema),
    defaultValues: { name: '', type: 'A', value: '', ttlOverride: null },
  });

  const api = useDnsApi();
  const { mutateAsync: createRecord, isPending } = useMutation({
    mutationFn: (body: CreateDnsRecord) => api.createRecord(zoneId, domainId, body),
    meta: { successMessage: 'Record created' },
  });

  const onSubmit = form.handleSubmit(async (data) => {
    await createRecord(data);

    await queryClient.invalidateQueries({ queryKey: dnsKeys.records(zoneId, domainId) });
    form.reset();
    onOpenChange(false);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Add DNS Record</DialogTitle>
            <DialogDescription>Create a new manual DNS record.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <FormInput control={form.control} name="name" label="Name" placeholder="host1" autoFocus />
            <FormSelect
              control={form.control}
              name="type"
              label="Type"
              options={
                [
                  { label: 'A', value: 'A' },
                  { label: 'AAAA', value: 'AAAA' },
                  { label: 'PTR', value: 'PTR' },
                ] as const
              }
              placeholder="Select type"
            />
            <FormInput control={form.control} name="value" label="Value" placeholder="10.0.0.1" />
            <FormNumberInput
              control={form.control}
              name="ttlOverride"
              label="TTL Override"
              placeholder="Leave blank to inherit zone default"
              min={1}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending}>Create Record</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditRecordDialog({
  zoneId,
  domainId,
  record,
  onOpenChange,
}: {
  zoneId: string;
  domainId: string;
  record: DnsRecord;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  // Validated with the create schema so the name and value are checked against the record's type.
  const form = useForm({
    resolver: zodResolver(CreateDnsRecordSchema),
    defaultValues: { name: record.name, type: record.type, value: record.value, ttlOverride: record.ttlOverride },
  });
  const api = useDnsApi();
  const { mutateAsync: updateRecord, isPending } = useMutation({
    mutationFn: (body: UpdateDnsRecord) => api.updateRecord(zoneId, domainId, record.id, body),
    meta: { successMessage: 'Record updated' },
  });

  const onSubmit = form.handleSubmit(async ({ name, value, ttlOverride }) => {
    // A cleared field is undefined, which the update reads as unchanged; null clears the override.
    await updateRecord({ name, value, ttlOverride: ttlOverride ?? null });
    await queryClient.invalidateQueries({ queryKey: dnsKeys.records(zoneId, domainId) });
    onOpenChange(false);
  });

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>Edit {record.type} Record</DialogTitle>
            <DialogDescription>A record keeps its type; delete and recreate it to change the type.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <FormInput control={form.control} name="name" label="Name" autoFocus />
            <FormInput control={form.control} name="value" label="Value" />
            <FormNumberInput
              control={form.control}
              name="ttlOverride"
              label="TTL Override"
              placeholder="Leave blank to inherit zone default"
              min={1}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Cancel
            </Button>
            <FormSubmitButton pending={isPending}>Save Changes</FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteRecordDialog({
  zoneId,
  domainId,
  record,
  open,
  onOpenChange,
}: {
  zoneId: string;
  domainId: string;
  record: DnsRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();

  const api = useDnsApi();
  const { mutateAsync: deleteRecord, isPending } = useMutation({
    mutationFn: () => api.deleteRecord(zoneId, domainId, record.id),
    meta: { successMessage: 'Record deleted' },
  });

  const onDelete = async () => {
    await deleteRecord();

    await queryClient.invalidateQueries({ queryKey: dnsKeys.records(zoneId, domainId) });
    onOpenChange(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-[425px]">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Record</AlertDialogTitle>
          <AlertDialogDescription>
            Are you sure you want to delete the <strong>{record.type}</strong> record{' '}
            <strong className="font-mono">{record.name}</strong> pointing to{' '}
            <strong className="font-mono">{record.value}</strong>?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onDelete} disabled={isPending}>
            {isPending ? 'Deleting...' : 'Delete Record'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ServerLink({ deviceId }: { deviceId: string }) {
  const href = useDnsApi().hrefs.server(deviceId);
  if (!href) return null;
  return (
    <Link to={href} className="text-muted-foreground hover:text-foreground" aria-label="Open server">
      <Server className="h-3.5 w-3.5" />
    </Link>
  );
}
