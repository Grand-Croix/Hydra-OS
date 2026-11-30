import { LIVE_OS_SLUGS, LIVE_OS_SOURCES } from '@repo/utils';
import { z } from 'zod';

export const DeviceRecordSchema = z
  .object({
    id: z
      .string()
      .describe('Hydra OS device UUID for real devices; a deterministic placeholder UUIDv5 for unknown devices.'),
    is_placeholder: z
      .boolean()
      .default(false)
      .describe(
        'True for hub-minted placeholder records (unknown PXE-booting device); false/omitted for real devices.',
      ),
    status: z
      .string()
      .nullable()
      .describe('Server.lifecycleStatus (falling back to Device.status) — drives boot target.'),
    role: z
      .string()
      .nullable()
      .describe(
        'Canonical hyphenated device-role boot slug (marketplace-hosts or brokkr-bridge; null mid-commissioning).',
      ),
    installed_os: z
      .string()
      .nullable()
      .describe("The deployment's selected OS slug — booted off disk when no rescue_os is set."),
    rescue_os: z
      .string()
      .nullable()
      .describe(
        "Transient boot override slug (brokkr-discovery during provision/deprovision, the server's live OS layer for rescue mode); booted instead of installed_os when set.",
      ),
    live_os: z
      .enum(LIVE_OS_SLUGS)
      .describe(
        'Live OS layer the zone controller boots for this device: `brokkr-live` (full image) or `brokkr-live-light`.',
      ),
    live_os_source: z
      .enum(LIVE_OS_SOURCES)
      .describe("Setting that chose live_os: server, commission, zone, platform, or 'default' when none is set."),
    platform_tags: z
      .array(z.string())
      .default([])
      .describe(
        'Lowercased, sorted slugs of the tags assigned to the device, read by the spoke when it renders the boot chain; always empty on a placeholder.',
      ),
    device_type: z
      .string()
      .nullable()
      .describe(
        'DeviceModel slug. The zone controller computes `pci_realloc_off` / `purge_ttys` from this — no change to that logic.',
      ),
    netplan: z
      .string()
      .nullable()
      .describe(
        'Operator netplan override, verbatim. Null when none is set; the zone controller then reads the live netplan atom.',
      ),
    serial_port_recommended: z
      .string()
      .nullable()
      .describe(
        'Console serial port (e.g. ttyS1) — the in-band probed answer when available, else the heuristic recommendation; the zone controller injects it into the kernel cmdline.',
      ),
    serial_baud_recommended: z
      .number()
      .int()
      .nullable()
      .describe(
        'Console baud for serial_port_recommended; the zone controller injects it into the kernel cmdline (defaults to 115200 when null).',
      ),
    purge_ttys: z
      .boolean()
      .default(false)
      .describe(
        'Server.purgeTtys: the zone controller leaves every serial console off the live boot kernel cmdline when true.',
      ),
    location_network_type: z.string().nullable().describe('East-west fabric type — from Zone.eastWestNetworkType.'),
    is_vpc: z.boolean().default(false).describe('Location is a VPC fabric — sourced from Zone.networkType === VPC.'),
    last_job_id: z.string().nullable().describe('Last lifecycle job id touching this device.'),
    buildarch: z
      .string()
      .nullable()
      .describe(
        'iPXE buildarch from PXE boot — used for placeholder records only; null on real records (the zone controller has buildarch from the request).',
      ),
  })
  .strict();

export type DeviceRecord = z.infer<typeof DeviceRecordSchema>;
