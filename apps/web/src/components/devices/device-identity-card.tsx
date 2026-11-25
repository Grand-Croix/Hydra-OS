import { ButtonLink } from '@repo/ui/components/button-link';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactCard } from '@repo/ui/components/fact-card';
import type { LinkOptions } from '@tanstack/react-router';
import { IdCard, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { useDeviceAccess } from './use-device-access';

interface IdentityFields {
  name: string | null;
  serial: string | null;
  chassisSerial: string | null;
  assetTag: string | null;
  description: string | null;
}

/** `children` rows sit between Nickname and Serial; a null `edit` hides the Edit button. */
export function DeviceIdentityCard({
  device,
  nickname,
  edit,
  children,
}: {
  device: IdentityFields;
  nickname: string | null | undefined;
  edit: LinkOptions | null;
  children?: ReactNode;
}) {
  const access = useDeviceAccess();
  return (
    <FactCard
      icon={IdCard}
      title="Identity"
      action={
        edit &&
        access.canEdit && (
          <ButtonLink variant="ghost" size="sm" className="h-7 px-2" disabled={access.pending} {...edit}>
            <Pencil className="mr-1 h-3 w-3" />
            Edit
          </ButtonLink>
        )
      }
    >
      <SummaryRow label="Name">{device.name}</SummaryRow>
      <SummaryRow label="Nickname">{nickname}</SummaryRow>
      {children}
      <SummaryRow label="Serial">{device.serial}</SummaryRow>
      <SummaryRow label="Chassis serial">{device.chassisSerial}</SummaryRow>
      <SummaryRow label="Asset tag">{device.assetTag}</SummaryRow>
      <SummaryRow label="Description">
        {device.description && <span className="whitespace-pre-line">{device.description}</span>}
      </SummaryRow>
    </FactCard>
  );
}
