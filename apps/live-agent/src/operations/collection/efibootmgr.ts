import { z } from 'zod';

import { registerOperation } from '../../dispatch/registry';
import { getErrorMessage } from '../../errors';
import { runEfibootmgrViaJc } from '../efibootmgr-exec';

const EfiBootOptionSchema = z
  .object({
    boot_option_reference: z.string().optional(),
    display_name: z.string().optional(),
    uefi_device_path: z.string().optional(),
    boot_option_enabled: z.boolean().optional(),
  })
  .passthrough();

const EfibootmgrSchema = z
  .object({
    boot_current: z.string().optional(),
    boot_next: z.string().optional(),
    timeout_seconds: z.number().optional(),
    boot_order: z.array(z.string()).optional(),
    boot_options: z.array(EfiBootOptionSchema).optional(),
    mirror_memory_below_4gb: z.boolean().optional(),
    mirrored_percentage_above_4g: z.number().optional(),
  })
  .passthrough();

export function registerEfibootmgrCollector(): void {
  registerOperation('collection.efibootmgr', async () => {
    const stdout = await runEfibootmgrViaJc(['-v']);
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout);
    } catch (error) {
      throw new Error(`jc --efibootmgr emitted non-JSON output: ${getErrorMessage(error)}`);
    }
    return { efibootmgr: EfibootmgrSchema.parse(parsed) };
  });
}
