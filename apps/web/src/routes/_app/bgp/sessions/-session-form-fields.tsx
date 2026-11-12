import type { AsnSummary, BgpSession } from '@repo/api-client';
import { BGP_SESSION_STATUS_OPTIONS } from '@repo/domain-ui/components/bgp-badges';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { FormTextarea } from '@repo/ui/form/form-textarea';
import { asnLabel } from '@repo/utils';
import type { Control } from 'react-hook-form';
import {
  AsnCombobox,
  BgpPeerGroupCombobox,
  CircuitCombobox,
  DeviceCombobox,
  IpAddressCombobox,
  PrefixListCombobox,
  seedOption,
} from '~/components/fk-comboboxes';
import type { SessionFormData } from './-session-form';

function asnSeed(summary: AsnSummary | null | undefined) {
  return summary ? { value: summary.id, label: asnLabel(summary.asn) } : undefined;
}

/** `session` seeds the comboboxes with the current labels so edit shows names, not ids, before the search loads. */
export function SessionFormFields({ control, session }: { control: Control<SessionFormData>; session?: BgpSession }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="name" label="Name" placeholder="Ark-Transit-A" />
      <FormSelect control={control} name="status" label="Status" options={BGP_SESSION_STATUS_OPTIONS} />
      <FormTextarea control={control} name="description" label="Description" rows={3} className="sm:col-span-2" />
      <DeviceCombobox control={control} name="deviceId" seedOption={seedOption(session?.device)} />
      <BgpPeerGroupCombobox control={control} name="peerGroupId" seedOption={seedOption(session?.peerGroup)} />
      <AsnCombobox control={control} name="localAsnId" label="Local ASN" seedOption={asnSeed(session?.localAsn)} />
      <IpAddressCombobox
        control={control}
        name="localAddressId"
        label="Local address"
        seedOption={
          session?.localAddress ? { value: session.localAddress.id, label: session.localAddress.address } : undefined
        }
      />
      <AsnCombobox control={control} name="remoteAsnId" label="Remote ASN" seedOption={asnSeed(session?.remoteAsn)} />
      <IpAddressCombobox
        control={control}
        name="remoteAddressId"
        label="Remote address"
        seedOption={
          session?.remoteAddress ? { value: session.remoteAddress.id, label: session.remoteAddress.address } : undefined
        }
      />
      <PrefixListCombobox
        control={control}
        name="prefixListInId"
        label="Prefix list in"
        seedOption={seedOption(session?.prefixListIn)}
      />
      <PrefixListCombobox
        control={control}
        name="prefixListOutId"
        label="Prefix list out"
        seedOption={seedOption(session?.prefixListOut)}
      />
      <CircuitCombobox
        control={control}
        name="circuitId"
        noneLabel="None"
        description="Transit circuit that carries this session."
        seedOption={session?.circuit ? { value: session.circuit.id, label: session.circuit.cid } : undefined}
      />
    </div>
  );
}
