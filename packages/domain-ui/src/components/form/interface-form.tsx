import {
  DcimInterfaceLinkTypeSchema,
  DcimInterfaceModeSchema,
  type DcimInterface,
  type UpdateDcimInterfaceRequest,
} from '@repo/api-client';
import { FieldDescription, FieldSeparator, FieldSet } from '@repo/ui/components/field';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { enumOptions } from '../../enum-options';

export const INTERFACE_LINK_TYPE_OPTIONS = enumOptions(DcimInterfaceLinkTypeSchema, { INFINIBAND: 'InfiniBand' });
export const INTERFACE_MODE_OPTIONS = enumOptions(DcimInterfaceModeSchema);

/** The interface links and the discovery-written columns, as form strings; empty clears the column. */
export const interfaceExtraFormSchema = z.object({
  lagId: z.string(),
  parentId: z.string(),
  guid: z.string(),
  portState: z.string(),
  maxSpeedGbps: z.string().regex(/^\d*$/, 'Must be a whole number'),
  pciDeviceId: z.string(),
  lldpNeighborName: z.string(),
  lldpNeighborPort: z.string(),
  lldpNeighborDescr: z.string(),
  lldpNeighborMgmtIp: z.string(),
});
export type InterfaceExtraFormValues = z.infer<typeof interfaceExtraFormSchema>;

type InterfaceExtraSource = Pick<
  DcimInterface,
  | 'lagId'
  | 'parentId'
  | 'guid'
  | 'portState'
  | 'maxSpeedGbps'
  | 'pciDeviceId'
  | 'lldpNeighborName'
  | 'lldpNeighborPort'
  | 'lldpNeighborDescr'
  | 'lldpNeighborMgmtIp'
>;

export function interfaceExtraFormValues(iface: Partial<InterfaceExtraSource>): InterfaceExtraFormValues {
  return {
    lagId: iface.lagId ?? '',
    parentId: iface.parentId ?? '',
    guid: iface.guid ?? '',
    portState: iface.portState ?? '',
    maxSpeedGbps: iface.maxSpeedGbps?.toString() ?? '',
    pciDeviceId: iface.pciDeviceId ?? '',
    lldpNeighborName: iface.lldpNeighborName ?? '',
    lldpNeighborPort: iface.lldpNeighborPort ?? '',
    lldpNeighborDescr: iface.lldpNeighborDescr ?? '',
    lldpNeighborMgmtIp: iface.lldpNeighborMgmtIp ?? '',
  };
}

type InterfaceExtraBody = Required<Pick<UpdateDcimInterfaceRequest, keyof InterfaceExtraFormValues>>;

function extraBody(values: InterfaceExtraFormValues): InterfaceExtraBody {
  const text = (value: string) => value.trim() || null;
  return {
    lagId: values.lagId || null,
    parentId: values.parentId || null,
    guid: text(values.guid),
    portState: text(values.portState),
    maxSpeedGbps: values.maxSpeedGbps === '' ? null : Number(values.maxSpeedGbps),
    pciDeviceId: text(values.pciDeviceId),
    lldpNeighborName: text(values.lldpNeighborName),
    lldpNeighborPort: text(values.lldpNeighborPort),
    lldpNeighborDescr: text(values.lldpNeighborDescr),
    lldpNeighborMgmtIp: text(values.lldpNeighborMgmtIp),
  };
}

function changedOnly<T extends object>(next: T, prev: T): Partial<T> {
  const changed: Partial<T> = {};
  for (const key in next) if (next[key] !== prev[key]) changed[key] = next[key];
  return changed;
}

/** Only the changed columns, so a save never writes back discovery values that were read before a newer collection. */
export function interfaceExtraUpdateBody(values: InterfaceExtraFormValues, initial: InterfaceExtraFormValues) {
  return changedOnly(extraBody(values), extraBody(initial));
}

type SiblingOption = { value: string; label: string };

export function InterfaceLinkFields({
  lagOptions,
  parentOptions,
}: {
  lagOptions: SiblingOption[];
  parentOptions: SiblingOption[];
}) {
  const { control } = useFormContext<InterfaceExtraFormValues>();
  return (
    <>
      <FormSelect
        control={control}
        name="lagId"
        label="LAG"
        placeholder="None"
        options={lagOptions}
        clearable
        description="The bond this interface is a member of."
      />
      <FormSelect
        control={control}
        name="parentId"
        label="Parent interface"
        placeholder="None"
        options={parentOptions}
        clearable
        description="The interface a VLAN sub-interface sits on."
      />
    </>
  );
}

/** The columns discovery writes, set apart because the next collection may overwrite a manual edit. */
export function InterfaceDiscoveredFields() {
  const { control } = useFormContext<InterfaceExtraFormValues>();
  return (
    <>
      <FieldSeparator>Discovered</FieldSeparator>
      <FieldSet>
        <FieldDescription>
          Discovery writes these from the device. A change here holds until the next collection overwrites it.
        </FieldDescription>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormInput control={control} name="guid" label="InfiniBand GUID" />
          <FormInput control={control} name="portState" label="InfiniBand port state" />
          <FormInput control={control} name="maxSpeedGbps" label="Max speed (Gbps)" inputMode="numeric" />
          <FormInput control={control} name="pciDeviceId" label="PCI device ID" />
          <FormInput control={control} name="lldpNeighborName" label="LLDP neighbor" />
          <FormInput control={control} name="lldpNeighborPort" label="LLDP neighbor port" />
          <FormInput control={control} name="lldpNeighborMgmtIp" label="LLDP neighbor management IP" />
          <FormInput control={control} name="lldpNeighborDescr" label="LLDP neighbor description" />
        </div>
      </FieldSet>
    </>
  );
}

type Named = { id: string; name: string };

/** LAG and parent choices from a device's interfaces: never itself, and always its current links. */
export function interfaceLinkOptions(
  siblings: (Named & { type: string | null })[],
  self: { id: string; lag?: Named | null; parent?: Named | null },
): { lagOptions: SiblingOption[]; parentOptions: SiblingOption[] } {
  const others = siblings.filter((sibling) => sibling.id !== self.id);
  const withCurrent = (list: Named[], current: Named | null | undefined) =>
    (current && !list.some((item) => item.id === current.id) ? [current, ...list] : list).map((item) => ({
      value: item.id,
      label: item.name,
    }));
  return {
    lagOptions: withCurrent(
      others.filter((sibling) => sibling.type === 'BOND'),
      self.lag,
    ),
    parentOptions: withCurrent(others, self.parent),
  };
}
