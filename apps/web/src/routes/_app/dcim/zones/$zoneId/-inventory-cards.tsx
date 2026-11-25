import type { Zone, ZoneInventory } from '@repo/api-client';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import { FactGrid, FactStack } from '@repo/ui/components/fact-grid';
import { Link } from '@tanstack/react-router';
import { Boxes, HardDrive, PackageOpen } from 'lucide-react';
import { DeviceRoleCountRows } from '~/components/devices/device-role-counts';

type ZonePillListPath =
  | '/dcim/racks'
  | '/dcim/cables'
  | '/ipam/prefixes'
  | '/ipam/vlans'
  | '/ipam/ip-ranges'
  | '/circuits/circuits'
  | '/bgp/sessions'
  | '/dcim/interfaces';

interface CountRowProps {
  label: string;
  count: number;
  zonePill: string | undefined;
  /** List that takes the zone as a `zone:eq:<name>` filter pill. */
  pillList?: ZonePillListPath;
}

function CountRow({ label, count, zonePill, pillList }: CountRowProps) {
  if (count === 0) return null;
  const linkClass = 'text-primary hover:underline';
  return (
    <SummaryRow label={label}>
      {pillList && zonePill ? (
        <Link to={pillList} search={{ filters: zonePill }} className={linkClass}>
          {count}
        </Link>
      ) : (
        count
      )}
    </SummaryRow>
  );
}

// The pill grammar splits on `|` with no escape, so a zone name holding one cannot be a pill value.
function zoneFilterPill(name: string): string | undefined {
  return name.includes('|') ? undefined : `zone:eq:${name}`;
}

/** NetBox Site "Related objects" plus "Non-racked devices": what the zone holds, each count linking to its list. */
export function ZoneInventoryCards({ zone, inventory }: { zone: Zone; inventory: ZoneInventory }) {
  const zonePill = zoneFilterPill(zone.name);
  const { devicesByRole, unrackedByRole, ...objects } = inventory;
  const hasObjects = Object.values(objects).some((count) => count > 0);
  return (
    <FactGrid>
      <FactCard icon={HardDrive} title="Devices">
        <DeviceRoleCountRows counts={devicesByRole} filters={zonePill} emptyMessage="No devices in this zone." />
      </FactCard>
      <FactStack>
        <FactCard icon={Boxes} title="Inventory">
          {hasObjects ? (
            <>
              <CountRow label="Racks" count={objects.racks} zonePill={zonePill} pillList="/dcim/racks" />
              <CountRow label="Cables" count={objects.cables} zonePill={zonePill} pillList="/dcim/cables" />
              <CountRow label="Interfaces" count={objects.interfaces} zonePill={zonePill} pillList="/dcim/interfaces" />
              <CountRow label="Prefixes" count={objects.prefixes} zonePill={zonePill} pillList="/ipam/prefixes" />
              <CountRow label="VLANs" count={objects.vlans} zonePill={zonePill} pillList="/ipam/vlans" />
              <CountRow label="IP ranges" count={objects.ipRanges} zonePill={zonePill} pillList="/ipam/ip-ranges" />
              <CountRow label="Circuits" count={objects.circuits} zonePill={zonePill} pillList="/circuits/circuits" />
              <CountRow label="BGP sessions" count={objects.bgpSessions} zonePill={zonePill} pillList="/bgp/sessions" />
              <CountRow label="Clusters" count={objects.clusters} zonePill={zonePill} />
            </>
          ) : (
            <p className="text-text-muted text-sm">Nothing is recorded in this zone yet.</p>
          )}
        </FactCard>
        {unrackedByRole.length > 0 && (
          <FactCard icon={PackageOpen} title="Unracked devices">
            <DeviceRoleCountRows
              counts={unrackedByRole}
              filters={zonePill && `${zonePill}|unracked:eq:Yes`}
              emptyMessage="Every device in this zone is racked."
            />
          </FactCard>
        )}
      </FactStack>
    </FactGrid>
  );
}
