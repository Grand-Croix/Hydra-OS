import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const netplanShapeSchema = z.object({
  network: z.object({
    ethernets: z
      .record(
        z.object({
          match: z.object({ name: z.string().optional() }).optional(),
          dhcp4: z.boolean().optional(),
        }),
      )
      .optional(),
  }),
});

// a pure classifier with its own spec, kept out of the nest composition root
// the hub renders exactly this shape when a prefix has no gateway; any other netplan without addresses is plain dhcp
export function isFallbackDhcpNetplan(netplanYaml: string): boolean {
  const parsed = netplanShapeSchema.safeParse(parseYaml(netplanYaml));
  if (!parsed.success) return false;
  return Object.values(parsed.data.network.ethernets ?? {}).some(
    (ethernet) => ethernet.match?.name === '*' && ethernet.dhcp4 === true,
  );
}
