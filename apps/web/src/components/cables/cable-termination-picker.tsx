import { DcimCableTerminationTypeSchema } from '@repo/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { FormSelect } from '@repo/ui/form/form-select';
import { sentenceCase } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { Control, FieldValues, Path } from 'react-hook-form';
import { useWatch } from 'react-hook-form';
import { CircuitCombobox, CircuitSideCombobox, DeviceCombobox, SearchFkCombobox } from '~/components/fk-comboboxes';
import { tsr } from '~/lib/api';

const TERMINATION_TYPE_OPTIONS = DcimCableTerminationTypeSchema.options.map((value) => ({
  value,
  label: sentenceCase(value),
}));

function usePortOptions(terminationType: string | undefined, deviceId: string | undefined, search: string) {
  const on = (t: string) => terminationType === t && !!deviceId;
  const q = (type: string) => ({
    queryKey: ['cable-port', type, deviceId, search],
    queryData: { query: { deviceId, search: search || undefined, pageSize: 100 } },
    enabled: on(type),
    placeholderData: keepPreviousData,
  });

  const iface = tsr.listDcimInterfaces.useQuery(q('INTERFACE'));
  const consolePort = tsr.listDcimConsolePorts.useQuery(q('CONSOLE_PORT'));
  const consoleServerPort = tsr.listDcimConsoleServerPorts.useQuery(q('CONSOLE_SERVER_PORT'));
  const powerPort = tsr.listDcimPowerPorts.useQuery(q('POWER_PORT'));
  const powerOutlet = tsr.listDcimPowerOutlets.useQuery(q('POWER_OUTLET'));
  const frontPort = tsr.listDcimFrontPorts.useQuery(q('FRONT_PORT'));
  const rearPort = tsr.listDcimRearPorts.useQuery(q('REAR_PORT'));

  const optionMap: Record<string, { value: string; label: string }[]> = {
    INTERFACE: iface.data?.status === 200 ? iface.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
    CONSOLE_PORT:
      consolePort.data?.status === 200 ? consolePort.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
    CONSOLE_SERVER_PORT:
      consoleServerPort.data?.status === 200
        ? consoleServerPort.data.body.data.map((p) => ({ value: p.id, label: p.name }))
        : [],
    POWER_PORT:
      powerPort.data?.status === 200 ? powerPort.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
    POWER_OUTLET:
      powerOutlet.data?.status === 200 ? powerOutlet.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
    FRONT_PORT:
      frontPort.data?.status === 200 ? frontPort.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
    REAR_PORT:
      rearPort.data?.status === 200 ? rearPort.data.body.data.map((p) => ({ value: p.id, label: p.name })) : [],
  };
  return terminationType ? (optionMap[terminationType] ?? []) : [];
}

function PortCombobox<T extends FieldValues>({
  control,
  name,
  deviceId,
  terminationType,
}: {
  control: Control<T>;
  name: Path<T>;
  deviceId?: string;
  terminationType?: string;
}) {
  function usePortOptionsForEnd(search: string) {
    return usePortOptions(terminationType, deviceId, search);
  }
  const ready = !!deviceId && !!terminationType;
  return (
    <SearchFkCombobox
      key={`${terminationType}:${deviceId}`}
      control={control}
      name={name}
      label="Port"
      useOptions={usePortOptionsForEnd}
      disabled={!ready}
      placeholder={ready ? 'Select a port' : 'Select a device and port type first'}
      emptyMessage="No matching ports on this device"
    />
  );
}

interface TerminationFieldsProps<T extends FieldValues> {
  control: Control<T>;
  resetPort: () => void;
  resetOwner: () => void;
  /** The device of a port, or the circuit of a circuit side. */
  ownerName: Path<T>;
  typeName: Path<T>;
  portName: Path<T>;
}

const isCircuitSide = (type: string | undefined) => type === 'CIRCUIT_TERMINATION';

/** Port type, then its device (or circuit) and port (or side) for one cable end; later fields reset when an earlier one changes. */
export function CableTerminationFields<T extends FieldValues>({
  control,
  resetPort,
  resetOwner,
  ownerName,
  typeName,
  portName,
}: TerminationFieldsProps<T>) {
  const ownerId = useWatch({ control, name: ownerName });
  const terminationType = useWatch({ control, name: typeName });
  const onCircuit = isCircuitSide(terminationType);

  // Skip the mount run so a prefilled end survives; reset only on a change.
  const previous = useRef({ ownerId, terminationType });
  useEffect(() => {
    const before = previous.current;
    if (before.ownerId === ownerId && before.terminationType === terminationType) return;
    previous.current = { ownerId, terminationType };
    if (isCircuitSide(before.terminationType) !== onCircuit) resetOwner();
    resetPort();
  }, [ownerId, terminationType, onCircuit, resetOwner, resetPort]);

  return (
    <>
      <FormSelect
        control={control}
        name={typeName}
        label="Port type"
        options={TERMINATION_TYPE_OPTIONS}
        placeholder="Select a port type"
      />
      {onCircuit ? (
        <>
          <CircuitCombobox control={control} name={ownerName} />
          <CircuitSideCombobox control={control} name={portName} circuitId={ownerId || undefined} />
        </>
      ) : (
        <>
          <DeviceCombobox control={control} name={ownerName} label="Device" />
          <PortCombobox control={control} name={portName} deviceId={ownerId} terminationType={terminationType} />
        </>
      )}
    </>
  );
}

export function CableTerminationPicker<T extends FieldValues>({
  title,
  ...fields
}: TerminationFieldsProps<T> & { title: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <CableTerminationFields {...fields} />
      </CardContent>
    </Card>
  );
}
