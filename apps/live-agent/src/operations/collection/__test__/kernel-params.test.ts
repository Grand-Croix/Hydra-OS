import { operations } from '@repo/bridge-agent-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { run, readFile } = vi.hoisted(() => ({ run: vi.fn(), readFile: vi.fn() }));

vi.mock('../../../exec', () => ({ run }));
vi.mock('node:fs/promises', () => ({ readFile }));

import { clearOperationsForTests, getHandler, type HandlerContext } from '../../../dispatch/registry';
import { registerKernelParamsCollector } from '../kernel-params';

const CTX: HandlerContext = {
  work_id: 'test',
  signal: new AbortController().signal,
  reportProgress: () => {},
  emit: async () => {},
  resultDelivered: Promise.resolve(),
};

// lspci -nn of a GPU-less local-sim guest: "ATI" occurs inside "Corporation".
const SIM_LSPCI = [
  '00:00.0 Host bridge [0600]: Intel Corporation 82G33/G31/P35/P31 Express DRAM Controller [8086:29c0]',
  '00:01.0 PCI bridge [0604]: Red Hat, Inc. QEMU PCIe Root port [1b36:000c]',
  '00:1f.0 ISA bridge [0601]: Intel Corporation 82801IB (ICH9) LPC Interface Controller [8086:2918] (rev 02)',
  '00:1f.2 SATA controller [0106]: Intel Corporation 82801IR/IO/IH (ICH9R/DO/DH) 6 port SATA Controller [AHCI mode] [8086:2922] (rev 02)',
  '00:1f.3 SMBus [0c05]: Intel Corporation 82801I (ICH9 Family) SMBus Controller [8086:2930] (rev 02)',
  '01:00.0 Ethernet controller [0200]: Red Hat, Inc. Virtio network device [1af4:1041] (rev 01)',
  '02:00.0 Communication controller [0780]: Red Hat, Inc. Virtio console [1af4:1043] (rev 01)',
  '03:00.0 Non-Volatile memory controller [0108]: Red Hat, Inc. QEMU NVM Express Controller [1b36:0010] (rev 02)',
].join('\n');

const NVIDIA_GPU = '17:00.0 3D controller [0302]: NVIDIA Corporation GH100 [H100 SXM5 80GB] [10de:2330] (rev a1)';
const AMD_GPU =
  '83:00.0 Display controller [0380]: Advanced Micro Devices, Inc. [AMD/ATI] Aqua Vanjaram [Instinct MI300X] [1002:74a1]';
const AMD_CHIPSET =
  '00:00.0 Host bridge [0600]: Advanced Micro Devices, Inc. [AMD] Starship/Matisse Root Complex [1022:1480]';
const ASPEED_VGA =
  '03:00.0 VGA compatible controller [0300]: ASPEED Technology, Inc. ASPEED Graphics Family [1a03:2000] (rev 52)';

async function analyze(lspci: string) {
  readFile.mockImplementation(async (path: string) => {
    if (path === '/proc/cmdline') return 'BOOT_IMAGE=/vmlinuz root=/dev/sda1';
    throw new Error(`ENOENT: ${path}`);
  });
  run.mockImplementation(async (cmd: string) => ({
    stdout: cmd === 'lspci' ? lspci : '',
    stderr: '',
    exit_code: 0,
  }));
  registerKernelParamsCollector();
  const reg = getHandler('collection.kernel_params');
  if (!reg) throw new Error('collection.kernel_params not registered');
  return operations['collection.kernel_params'].output.parse(await reg.handler({}, CTX)).kernel_params;
}

describe('collection.kernel_params gpu_type', () => {
  beforeEach(() => {
    clearOperationsForTests();
    run.mockReset();
    readFile.mockReset();
  });

  it('reports none on a GPU-less host whose lspci text contains "ATI" in other words', async () => {
    const result = await analyze(SIM_LSPCI);
    expect(result.hardware_analysis.gpu_type).toBe('none');
    expect(result.hardware_analysis.gpu_compatibility).toBeUndefined();
    expect(result.recommendations).toEqual([]);
  });

  it('reports none for an AMD-chipset host whose only VGA device is the BMC', async () => {
    const result = await analyze(`${AMD_CHIPSET}\n${ASPEED_VGA}`);
    expect(result.hardware_analysis.gpu_type).toBe('none');
  });

  it('reports nvidia from an NVIDIA display-class device and asks for nomodeset', async () => {
    const result = await analyze(`${SIM_LSPCI}\n${NVIDIA_GPU}`);
    expect(result.hardware_analysis.gpu_type).toBe('nvidia');
    expect(result.hardware_analysis.gpu_compatibility).toBe('needs_nomodeset');
    expect(result.recommendations.map((r) => r.parameter)).toEqual(['nomodeset']);
  });

  it('reports amd from an AMD display-class device', async () => {
    const result = await analyze(`${SIM_LSPCI}\n${AMD_GPU}`);
    expect(result.hardware_analysis.gpu_type).toBe('amd');
    expect(result.hardware_analysis.gpu_compatibility).toBeUndefined();
  });
});
