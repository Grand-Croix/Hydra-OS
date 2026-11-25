import { Injectable } from '@nestjs/common';
import type { CollectorHandler, DeviceMutation, DeviceSolConfigUpsert } from '../collector.types';
import { type SerialPortsInput, serialPortsSchema } from './serial_ports.schema';

@Injectable()
export class SerialPortsHandler implements CollectorHandler<SerialPortsInput> {
  readonly name = 'serial_ports' as const;
  readonly schema = serialPortsSchema;

  async handle(input: SerialPortsInput): Promise<DeviceMutation> {
    const sol = input.bmc_sol_hardware;
    const rec = input.hardware_recommendations;
    const resolved = input.resolved;
    const availablePorts = Object.keys(input.ports ?? {});

    // the recommendation, resolved and port fields are omitted, not nulled: a probe that saw none must not overwrite what a seed or an earlier probe recorded
    const solConfig: DeviceSolConfigUpsert = {
      solCapable: sol.sol_capable ?? null,
      solEnabled: sol.sol_enabled ?? null,
      hardwareChannel: sol.hardware_channel ?? null,
      baudRate: sol.hardware_baud_rate ?? rec.recommended_baud ?? null,
      port: sol.hardware_port ?? null,
      encryptionCapable: sol.encryption_capable ?? null,
      ...(rec.optimal_port !== undefined ? { optimalPort: rec.optimal_port } : {}),
      ...(rec.bmc_channel_mapping !== undefined ? { bmcChannelMapping: rec.bmc_channel_mapping } : {}),
      ...(resolved
        ? {
            resolvedPort: resolved.port,
            resolvedBaud: resolved.baud,
            resolvedSource: resolved.source,
            resolvedConfirmed: resolved.confirmed,
          }
        : {}),
      ...(availablePorts.length > 0 ? { availablePorts } : {}),
    };

    return { upserts: { solConfig } };
  }
}
