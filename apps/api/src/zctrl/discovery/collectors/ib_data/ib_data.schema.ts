import { z } from 'zod';

const ibPortSchema = z
  .object({
    mlx5_name: z.string().min(1),
    guid: z.string().min(1),
    node_guid: z.string().nullable().optional(),
    speed: z.string().nullable().optional(),
    speed_kbps: z.number().int().nonnegative().optional(),
    max_speed_gbps: z.number().int().nullable().optional(),
    pci_device_id: z.string().optional(),
    link_type: z.string().optional(),
    port_state: z.string().optional(),
    port_phys_state: z.string().optional(),
    link_oper_up: z.boolean().optional(),
    link_physical_up: z.boolean().optional(),
  })
  .passthrough();

// InfiniBand zones: the agent reports null for any sysfs file it cannot read, which must not drop the whole port.
const infinibandZonePortSchema = ibPortSchema.extend({
  guid: z.string().min(1).nullable(),
  pci_device_id: z.string().nullable().optional(),
  link_type: z.string().nullable().optional(),
  port_state: z.string().nullable().optional(),
  port_phys_state: z.string().nullable().optional(),
  link_oper_up: z.boolean().nullable().optional(),
  link_physical_up: z.boolean().nullable().optional(),
});

export const ibDataSchema = z.array(z.unknown());
export { ibPortSchema, infinibandZonePortSchema };
export type IbDataInput = z.infer<typeof ibDataSchema>;
