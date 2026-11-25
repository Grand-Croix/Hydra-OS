import { keepPreviousData } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import { Bot, KeyRound, MoreHorizontal, Plus, Trash2, UserCheck, UserX } from 'lucide-react';
import { useMemo, useState } from 'react';

import type { ServiceUser } from '@repo/api-client';
import { ServerDataTable } from '@repo/domain-ui/components/server-data-table';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { useServerTable } from '@repo/domain-ui/hooks/use-server-table';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { formatShortDate, getRoleBadgeVariant } from '@repo/utils';
import { BootScreen } from '~/components/boot-screen';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { ServiceUserApiKeysSheet } from './-api-keys-sheet';
import { DisableServiceUserDialog } from './-disable-dialog';
import { EnableServiceUserDialog } from './-enable-dialog';
import { MintServiceUserApiKeyDialog } from './-mint-key-dialog';
import { RemoveServiceUserDialog } from './-remove-dialog';

export const Route = createFileRoute('/_app/organizations/service-users')({
  staticData: { breadcrumb: 'Service Users' },
  component: ServiceUsersPage,
});

interface ServiceUserActions {
  canManage: boolean;
  onViewKeys: (serviceUser: ServiceUser) => void;
  onMint: (serviceUser: ServiceUser) => void;
  onDisable: (serviceUser: ServiceUser) => void;
  onEnable: (serviceUser: ServiceUser) => void;
  onRemove: (serviceUser: ServiceUser) => void;
}

function getServiceUserColumns({
  canManage,
  onViewKeys,
  onMint,
  onDisable,
  onEnable,
  onRemove,
}: ServiceUserActions): ServerColumnDef<ServiceUser>[] {
  return [
    {
      accessorKey: 'name',
      header: 'Name',
      sortField: 'name',
      cell: ({ row }) => (
        <div className="flex items-center gap-2 overflow-hidden">
          <Bot className="text-muted-foreground h-4 w-4 shrink-0" />
          <span className="font-medium">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: 'role',
      header: 'Role',
      enableSorting: false,
      noTruncate: true,
      cell: ({ row }) => <Badge variant={getRoleBadgeVariant(row.original.role)}>{row.original.role}</Badge>,
    },
    {
      id: 'status',
      header: 'Status',
      enableSorting: false,
      size: 110,
      accessorFn: (row) => (row.disabled ? 'Disabled' : 'Active'),
      cell: ({ row }) =>
        row.original.disabled ? <Badge variant="secondary">Disabled</Badge> : <Badge variant="outline">Active</Badge>,
    },
    {
      id: 'apiKeys',
      header: 'API Keys',
      enableSorting: false,
      noTruncate: true,
      size: 120,
      accessorFn: (row) => row.apiKeys.length,
      cell: ({ row }) => {
        const count = row.original.apiKeys.length;
        return (
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0"
            aria-label={`View API keys for ${row.original.name}`}
            onClick={() => onViewKeys(row.original)}
          >
            {count} {count === 1 ? 'key' : 'keys'}
          </Button>
        );
      },
    },
    {
      accessorKey: 'createdAt',
      header: 'Created',
      sortField: 'createdAt',
      breakpoint: 'desktop',
      size: 130,
      cell: ({ row }) => (
        <span className="text-muted-foreground text-sm">{formatShortDate(row.original.createdAt)}</span>
      ),
    },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: '',
            size: 48,
            noTruncate: true,
            cell: ({ row }: { row: { original: ServiceUser } }) => {
              const serviceUser = row.original;
              return (
                <div className="flex justify-end">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8"
                        aria-label={`Actions for ${serviceUser.name}`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!serviceUser.disabled && (
                        <DropdownMenuItem onClick={() => onMint(serviceUser)}>
                          <KeyRound className="mr-2 h-4 w-4" />
                          Mint API Key
                        </DropdownMenuItem>
                      )}
                      {serviceUser.disabled && serviceUser.canEnable && (
                        <DropdownMenuItem onClick={() => onEnable(serviceUser)}>
                          <UserCheck className="mr-2 h-4 w-4" />
                          Enable
                        </DropdownMenuItem>
                      )}
                      {!serviceUser.disabled && (
                        <DropdownMenuItem className="text-destructive" onClick={() => onDisable(serviceUser)}>
                          <UserX className="mr-2 h-4 w-4" />
                          Disable
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem className="text-destructive" onClick={() => onRemove(serviceUser)}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            },
          } satisfies ServerColumnDef<ServiceUser>,
        ]
      : []),
  ];
}

function ServiceUsersPage() {
  useDocumentTitle('Service Users');
  const { can } = usePermissions();
  const canManage = can('service-user', 'manage');

  const [keysTargetId, setKeysTargetId] = useState<string | null>(null);
  const [mintTarget, setMintTarget] = useState<ServiceUser | null>(null);
  const [disableTarget, setDisableTarget] = useState<ServiceUser | null>(null);
  const [enableTarget, setEnableTarget] = useState<ServiceUser | null>(null);
  const [removeTarget, setRemoveTarget] = useState<ServiceUser | null>(null);

  const columns = useMemo(
    () =>
      getServiceUserColumns({
        canManage,
        onViewKeys: (serviceUser) => setKeysTargetId(serviceUser.id),
        onMint: setMintTarget,
        onDisable: setDisableTarget,
        onEnable: setEnableTarget,
        onRemove: setRemoveTarget,
      }),
    [canManage],
  );
  const table = useServerTable<ServiceUser>({ name: 'org-service-users', columns });

  const {
    data: serviceUsers,
    isPending,
    isFetching,
  } = tsr.listServiceUsers.useQuery({
    queryKey: ['service-users', table.query],
    queryData: { query: table.query },
    placeholderData: keepPreviousData,
  });

  const rows = serviceUsers?.status === 200 ? serviceUsers.body.data : [];
  const meta = serviceUsers?.status === 200 ? serviceUsers.body.meta : undefined;
  const keysTarget = keysTargetId ? rows.find(({ id }) => id === keysTargetId) : undefined;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bot className="h-5 w-5" />
                Service Users
              </CardTitle>
              <CardDescription>
                Non-interactive identities for automation. Each has a role in this organization and authenticates only
                with API keys minted for it.
              </CardDescription>
            </div>
            {canManage && (
              <Button asChild>
                <Link to="/organizations/service-users/create">
                  <Plus className="mr-2 h-4 w-4" />
                  Create Service User
                </Link>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <BootScreen />
          ) : !isFetching && meta && meta.totalItems === 0 && !table.search ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Bot className="text-muted-foreground mb-4 h-12 w-12" />
              <h3 className="text-lg font-medium">No Service Users</h3>
              <p className="text-muted-foreground mt-1 max-w-sm text-sm">
                Create a service user to give automation its own identity, role and API keys.
              </p>
              {canManage && (
                <Button asChild className="mt-4">
                  <Link to="/organizations/service-users/create">
                    <Plus className="mr-2 h-4 w-4" />
                    Create Your First Service User
                  </Link>
                </Button>
              )}
            </div>
          ) : (
            <ServerDataTable
              table={table}
              data={rows}
              meta={meta}
              isPending={isPending}
              isFetching={isFetching && !isPending}
              searchPlaceholder="Search service users..."
              searchLabel="Search service users"
              emptyMessage="No service users found"
            />
          )}
        </CardContent>
      </Card>
      {keysTarget && (
        <ServiceUserApiKeysSheet
          serviceUser={keysTarget}
          canManage={canManage}
          onMint={(serviceUser) => {
            setKeysTargetId(null);
            setMintTarget(serviceUser);
          }}
          onClose={() => setKeysTargetId(null)}
        />
      )}
      {mintTarget && (
        <MintServiceUserApiKeyDialog key={mintTarget.id} serviceUser={mintTarget} onClose={() => setMintTarget(null)} />
      )}
      {disableTarget && (
        <DisableServiceUserDialog
          key={disableTarget.id}
          serviceUser={disableTarget}
          onClose={() => setDisableTarget(null)}
        />
      )}
      {enableTarget && (
        <EnableServiceUserDialog
          key={enableTarget.id}
          serviceUser={enableTarget}
          onClose={() => setEnableTarget(null)}
        />
      )}
      {removeTarget && (
        <RemoveServiceUserDialog
          key={removeTarget.id}
          serviceUser={removeTarget}
          onClose={() => setRemoveTarget(null)}
        />
      )}
      <Outlet />
    </div>
  );
}
