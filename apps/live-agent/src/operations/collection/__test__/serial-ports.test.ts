import { operations } from '@repo/bridge-agent-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ access: vi.fn(), readdir: vi.fn(), readFile: vi.fn() }));
const exec = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('../../../exec', () => exec);
vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  return { ...actual, ...fs };
});

import { clearOperationsForTests, getHandler, type HandlerContext } from '../../../dispatch/registry';
import type { RunResult } from '../../../exec';
import { registerSerialPortsCollector, resolveSerialConsole } from '../serial-ports';

const HP_DL360_PORTS = {
  ttyS0: {
    hardware_line: 0,
    uart_type: '16550A',
    hardware_status: 'active' as const,
    base_baud: 115200,
    physically_accessible: true,
  },
  ttyS1: {
    hardware_line: 1,
    uart_type: '16550A',
    hardware_status: 'active' as const,
    base_baud: 115200,
    physically_accessible: true,
  },
  ttyS2: { hardware_line: 2, uart_type: 'unknown', hardware_status: 'inactive' as const, physically_accessible: true },
  ttyS3: { hardware_line: 3, uart_type: 'unknown', hardware_status: 'inactive' as const, physically_accessible: true },
};
const HP_DL360_SOL = {
  sol_capable: true,
  sol_enabled: true,
  hardware_channel: 2,
  hardware_baud_rate: 115200,
  hardware_port: 623,
};

describe('resolveSerialConsole', () => {
  it('picks COM2/ttyS1 by convention when multiple UARTs are active (HP DL360 Gen9)', () => {
    const r = resolveSerialConsole(HP_DL360_PORTS, HP_DL360_SOL);
    expect(r).not.toBeNull();
    expect(r?.port).toBe('ttyS1');
    expect(r?.baud).toBe(115200);
    expect(r?.source).toBe('vendor_table');
    expect(r?.confirmed).toBe(false);
  });

  it('treats a single active UART as hardware evidence (modem_hint)', () => {
    const r = resolveSerialConsole(
      { ttyS0: { hardware_line: 0, hardware_status: 'active', base_baud: 115200, physically_accessible: true } },
      { sol_capable: true, hardware_baud_rate: 57600 },
    );
    expect(r?.port).toBe('ttyS0');
    expect(r?.baud).toBe(57600);
    expect(r?.source).toBe('modem_hint');
  });

  it('prefers ttyAMA0 over another pl011 uart when no ttyS uart is active', () => {
    const r = resolveSerialConsole(
      {
        ttyAMA1: { hardware_line: 0, uart_type: 'PL011', hardware_status: 'active', physically_accessible: true },
        ttyAMA0: { hardware_line: 1, uart_type: 'PL011', hardware_status: 'active', physically_accessible: true },
      },
      { sol_capable: true, hardware_baud_rate: 115200 },
    );
    expect(r?.port).toBe('ttyAMA0');
    expect(r?.source).toBe('vendor_table');
  });

  it('returns null when the BMC is not SOL-capable', () => {
    expect(resolveSerialConsole(HP_DL360_PORTS, { sol_capable: false })).toBeNull();
  });

  it('returns null when no UART is active', () => {
    const inactive = { ttyS0: { hardware_line: 0, hardware_status: 'inactive' as const, physically_accessible: true } };
    expect(resolveSerialConsole(inactive, HP_DL360_SOL)).toBeNull();
  });

  it('defaults baud to 115200 when the BMC reports none', () => {
    const r = resolveSerialConsole(HP_DL360_PORTS, { sol_capable: true });
    expect(r?.baud).toBe(115200);
  });
});

const CTX: HandlerContext = {
  work_id: 'test',
  signal: new AbortController().signal,
  reportProgress: () => {},
  emit: async () => {},
  resultDelivered: Promise.resolve(),
};

const SOL_INFO = [
  'Set in progress                 : set-complete',
  'Enabled                         : true',
  'Force Encryption                : false',
  'Force Authentication            : false',
  'Non-Volatile Bit Rate (kbps)    : 115.2',
  'Payload Channel                 : 1 (0x01)',
  'Payload Port                    : 623',
].join('\n');

interface Machine {
  arch: string;
  tty: string[];
  present: string[];
  uarts?: Record<string, string>;
}

function result(exit_code: number, stdout = ''): RunResult {
  return { stdout, stderr: '', exit_code, duration_ms: 0 };
}

function setserialOutput(device: string, uart: string): string {
  return `${device}, UART: ${uart}, Port: 0x03f8, IRQ: 4\n\tBaud_base: 115200, close_delay: 50, divisor: 0\n`;
}

function fakeMachine(machine: Machine): void {
  const present = new Set(machine.present);
  fs.readdir.mockImplementation(async (path: string) => {
    if (path === '/sys/class/tty') return machine.tty;
    throw new Error(`ENOENT: ${path}`);
  });
  fs.access.mockImplementation(async (path: string) => {
    if (!present.has(path)) throw new Error(`ENOENT: ${path}`);
  });
  fs.readFile.mockRejectedValue(new Error('ENOENT: /proc/tty/driver/serial'));
  exec.run.mockImplementation(async (cmd: string, args: string[]) => {
    if (cmd === 'uname') return result(0, `${machine.arch}\n`);
    if (cmd === 'ipmitool') return result(0, SOL_INFO);
    if (cmd === 'setserial') {
      const device = args[1] ?? '';
      const uart = machine.uarts?.[device.replace('/dev/', '')];
      return uart === undefined ? result(1) : result(0, setserialOutput(device, uart));
    }
    return result(1);
  });
}

async function collect() {
  const reg = getHandler('collection.serial_ports');
  if (!reg) throw new Error('collection.serial_ports not registered');
  return operations['collection.serial_ports'].output.parse(await reg.handler({}, CTX));
}

describe('collection.serial_ports', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    clearOperationsForTests();
    registerSerialPortsCollector();
  });

  it('reports the pl011 console active and resolves it on an arm64 machine with no ttyS uart', async () => {
    fakeMachine({
      arch: 'aarch64',
      tty: ['console', 'tty0', 'ttyAMA0', 'hvc0'],
      present: ['/sys/class/tty/ttyAMA0/device', '/dev/ttyAMA0', '/dev/ipmi0'],
    });

    const { serial_ports } = await collect();

    expect(serial_ports.hardware_platform.architecture).toBe('aarch64');
    expect(serial_ports.detected_ports.ttyAMA0).toEqual({
      hardware_line: 0,
      uart_type: 'PL011',
      hardware_status: 'active',
      physically_accessible: true,
    });
    expect(Object.keys(serial_ports.ports ?? {})).toEqual(['ttyAMA0']);
    expect(serial_ports.resolved).toMatchObject({ port: 'ttyAMA0', baud: 115200, source: 'modem_hint' });
  });

  it('reports a two-digit pl011 line alongside ttyAMA0 in numeric order', async () => {
    fakeMachine({
      arch: 'aarch64',
      tty: ['console', 'ttyAMA10', 'ttyAMA0'],
      present: [
        '/sys/class/tty/ttyAMA0/device',
        '/dev/ttyAMA0',
        '/sys/class/tty/ttyAMA10/device',
        '/dev/ttyAMA10',
        '/dev/ipmi0',
      ],
    });

    const { serial_ports } = await collect();

    expect(Object.keys(serial_ports.ports ?? {})).toEqual(['ttyAMA0', 'ttyAMA10']);
    expect(serial_ports.detected_ports.ttyAMA10).toEqual({
      hardware_line: 10,
      uart_type: 'PL011',
      hardware_status: 'active',
      physically_accessible: true,
    });
    expect(serial_ports.resolved).toMatchObject({ port: 'ttyAMA0', source: 'vendor_table' });
  });

  it('keeps the ttyS1 answer on a machine whose 8250 uarts answer setserial', async () => {
    fakeMachine({
      arch: 'x86_64',
      tty: ['console', 'tty0', 'ttyS0', 'ttyS1', 'ttyS2', 'ttyS3'],
      present: ['/dev/ttyS0', '/dev/ttyS1', '/dev/ttyS2', '/dev/ttyS3', '/dev/ipmi0'],
      uarts: { ttyS0: '16550A', ttyS1: '16550A', ttyS2: 'unknown', ttyS3: 'unknown' },
    });

    const { serial_ports } = await collect();

    expect(Object.keys(serial_ports.detected_ports)).toEqual(['ttyS0', 'ttyS1', 'ttyS2', 'ttyS3']);
    expect(Object.keys(serial_ports.ports ?? {})).toEqual(['ttyS0', 'ttyS1']);
    expect(serial_ports.resolved).toMatchObject({ port: 'ttyS1', source: 'vendor_table' });
  });

  it('leaves a ttyAMA entry without a device link inactive and unresolved', async () => {
    fakeMachine({
      arch: 'aarch64',
      tty: ['console', 'ttyAMA0'],
      present: ['/dev/ttyAMA0', '/dev/ipmi0'],
    });

    const { serial_ports } = await collect();

    expect(serial_ports.detected_ports.ttyAMA0?.hardware_status).toBe('inactive');
    expect(serial_ports.ports).toEqual({});
    expect(serial_ports.resolved).toBeUndefined();
  });
});
