import type { Server } from '@repo/api-client';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Cpu, ExternalLink, HardDrive, MemoryStick, Network, Power, Server as ServerIcon, Zap } from 'lucide-react';
import { z } from 'zod';

import { DeviceStatusBadge } from '@repo/domain-ui/components/device-status-badge';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { DetailSection } from '@repo/ui/components/detail-section';
import { DetailSheetSkeleton } from '@repo/ui/components/detail-sheet-skeleton';
import { Separator } from '@repo/ui/components/separator';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@repo/ui/components/sheet';
import { useDetailSheet } from '@repo/ui/hooks/use-detail-sheet';
import { formatPriceFromCentsToDollars, formatSize, perDriveSizeGb } from '@repo/utils';
import { tsr } from '~/lib/api';

const searchSchema = z.object({
  deviceId: z.string(),
});

export const Route = createFileRoute('/_app/dcim/servers/_active/server-details')({
  validateSearch: searchSchema,
  component: ServerDetailsSheet,
});

function SpecRow({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="flex items-center justify-between py-1">
      <span className="text-muted-foreground text-sm">{label}</span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

function formatStorage(count: number | null | undefined, size: number | null | undefined, type: string) {
  const perDrive = perDriveSizeGb(count, size);
  if (perDrive == null) return null;
  return `${count}x ${formatSize(perDrive, 'GB', 2) ?? `${perDrive} GB`} ${type}`;
}

function ServerDetailsSheet() {
  const { deviceId } = Route.useSearch();
  const { open, closeSheet } = useDetailSheet({ to: '/dcim/servers', searchKey: 'deviceId' });

  const { data, isPending } = tsr.getServerById.useQuery({
    queryKey: ['server', deviceId],
    queryData: { params: { deviceId } },
  });

  const device = data?.status === 200 ? data.body : null;

  return (
    <Sheet
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) closeSheet();
      }}
    >
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-[50vw]">
        {isPending ? (
          <DetailSheetSkeleton />
        ) : device ? (
          <ServerDetailsContent device={device} />
        ) : (
          <div className="flex h-full items-center justify-center">
            <p className="text-muted-foreground">Server not found.</p>
          </div>
        )}

        <SheetFooter className="mt-6">
          <Button variant="outline" onClick={closeSheet}>
            Close
          </Button>
          {device && (
            <Button asChild>
              <Link to="/dcim/servers/$deviceId" params={{ deviceId }}>
                <ExternalLink className="mr-2 h-4 w-4" />
                View Full Overview
              </Link>
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ServerDetailsContent({ device }: { device: Server }) {
  const displayName = device.dcim?.nickname || device.name;
  const { cpu, gpu, memory, storage } = device.specs;
  const { networking, listing } = device;

  const storageLines = [
    formatStorage(storage.nvmeCount, storage.nvmeSize, 'NVMe'),
    formatStorage(storage.ssdCount, storage.ssdSize, 'SSD'),
    formatStorage(storage.hddCount, storage.hddSize, 'HDD'),
  ].filter(Boolean);

  const totalStorage = formatSize(storage.total, 'GB', 2);

  const gpuCount = gpu.count;
  const usePerGpu = !!(gpuCount && listing.onDemandPrice.perHour.perGpu);
  const unit = usePerGpu ? 'GPU/Hr' : '/Hr';
  const onDemand = usePerGpu ? listing.onDemandPrice.perHour.perGpu : listing.onDemandPrice.perHour.total;
  const floor = usePerGpu ? listing.interruptiblePrice.perHour.perGpu : listing.interruptiblePrice.perHour.total;

  return (
    <>
      <SheetHeader>
        <SheetTitle className="text-xl">{displayName}</SheetTitle>
        <SheetDescription className="flex flex-col gap-0.5">
          <span>{device.dcim?.nickname ?? device.name}</span>
          <span>ID: {device.id}</span>
        </SheetDescription>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {device.status?.label && <DeviceStatusBadge status={device.status.label} />}
          <DeviceStatusBadge status={device.powerStatus?.label || ''} icon={Power} />
          {device.role && <Badge variant="outline">{device.role}</Badge>}
          {device.ecoMode && <Badge variant="secondary">Eco Mode</Badge>}
          {device.isTeeCapable && <Badge variant="secondary">TEE Capable</Badge>}
        </div>
      </SheetHeader>

      <div className="mt-6 space-y-5">
        {device.zoneName && (
          <DetailSection icon={ServerIcon} title="Data Center">
            <SpecRow label="Data Center" value={device.zoneName || undefined} />
          </DetailSection>
        )}

        {gpu.model && (
          <DetailSection icon={Zap} title="GPU">
            <SpecRow label="Model" value={gpu.model} />
            <SpecRow label="Count" value={gpu.count} />
          </DetailSection>
        )}

        {cpu.model && (
          <DetailSection icon={Cpu} title="CPU">
            <SpecRow label="Model" value={cpu.model} />
            <SpecRow label="Physical CPUs" value={cpu.count} />
            <SpecRow label="Total Cores" value={cpu.totalCores} />
            <SpecRow label="Total Threads" value={cpu.totalThreads} />
          </DetailSection>
        )}

        {memory.total && (
          <DetailSection icon={MemoryStick} title="Memory">
            <SpecRow label="Total" value={formatSize(memory.total, 'GB', 2)} />
          </DetailSection>
        )}

        {(storageLines.length > 0 || totalStorage) && (
          <DetailSection icon={HardDrive} title={`Storage${totalStorage ? ` (${totalStorage})` : ''}`}>
            {storageLines.map((line, i) => (
              <div key={i} className="flex items-center justify-between py-1">
                <span className="text-sm">{line}</span>
              </div>
            ))}
          </DetailSection>
        )}

        <DetailSection icon={Network} title="Networking">
          <SpecRow label="IPv4" value={networking.ipv4 || undefined} />
          <SpecRow label="IPv6" value={networking.ipv6 || undefined} />
          <SpecRow label="MAC Address" value={networking.mac || undefined} />
          <SpecRow label="IPMI IP" value={networking.ipmiIp || undefined} />
          {networking.vpcCapable && (
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground text-sm">VPC Capable</span>
              <Badge variant="success" className="text-xs">
                Yes
              </Badge>
            </div>
          )}
        </DetailSection>

        <DetailSection icon={Zap} title="Pricing & Listing">
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground text-sm">Status</span>
            <Badge variant={listing.isActive ? 'default' : 'outline'}>{listing.isActive ? 'Listed' : 'Unlisted'}</Badge>
          </div>
          {listing.isInterruptibleOnly && (
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground text-sm">Mode</span>
              <span className="text-sm font-medium text-amber-500">Interruptible Only</span>
            </div>
          )}
          {onDemand ? (
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground text-sm">On Demand</span>
              <span className="text-sm font-medium text-emerald-500">
                {formatPriceFromCentsToDollars(onDemand)} {unit}
              </span>
            </div>
          ) : null}
          {floor ? (
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground text-sm">Floor</span>
              <span className="text-muted-foreground text-sm font-medium">
                {formatPriceFromCentsToDollars(floor)} {unit}
              </span>
            </div>
          ) : null}
        </DetailSection>

        <DetailSection icon={Zap} title="Deployment">
          {device.deployment ? (
            <>
              <SpecRow label="Deployer" value={device.deployment.deployerEmail || undefined} />
              {device.deployment.reservation && (
                <>
                  <SpecRow label="Billing" value={device.deployment.reservation.billingFrequency} />
                  <SpecRow
                    label="$/hr"
                    value={
                      device.deployment.reservation.pricePerDeviceHour != null
                        ? `$${device.deployment.reservation.pricePerDeviceHour.toFixed(2)}`
                        : undefined
                    }
                  />
                </>
              )}
            </>
          ) : (
            <p className="text-muted-foreground py-1 text-sm">No active deployment.</p>
          )}
        </DetailSection>

        {device.availableBaseLayers.length > 0 && (
          <>
            <Separator className="bg-border-dim" />
            <div>
              <h4 className="mb-2 text-sm font-medium">Available Base Layers ({device.availableBaseLayers.length})</h4>
              <div className="flex flex-wrap gap-1.5">
                {device.availableBaseLayers.map((layer) => (
                  <Badge key={layer.slug} variant="secondary" className="text-xs">
                    {layer.name}
                  </Badge>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
