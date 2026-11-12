// Covers the EFI pruning the provision wipe step relies on. forceBootDevice is driven with a
// stubbed system.getEfiBootMenu so it exercises the pruning decision alone; getEfiBootMenu's own
// tests drive the mocked `run`. Both go through the registry, so protocol schemas validate results.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../exec', () => ({
  run: vi.fn(),
}));

import {
  clearOperationsForTests,
  getHandler,
  replaceOperationForTests,
  type HandlerContext,
} from '../../dispatch/registry';
import { run } from '../../exec';
import { registerSystemOperations } from '../system';

const runMock = vi.mocked(run);
const ctx: HandlerContext = {
  work_id: 'w-1',
  signal: new AbortController().signal,
  reportProgress: () => {},
  emit: async () => {},
  resultDelivered: Promise.resolve(),
};

function stubBootMenu(menu: { boot_current: string | null; boot_order: string[] | null }): void {
  replaceOperationForTests('system.getEfiBootMenu', async () => ({
    ...menu,
    boot_options: null,
    boot_next: null,
  }));
}

async function invoke(operation: 'system.getEfiBootMenu' | 'system.forceBootDevice'): Promise<unknown> {
  const registration = getHandler(operation);
  if (registration === undefined) throw new Error(`${operation} not registered`);
  return registration.output.parse(await registration.handler({}, ctx));
}

function removedBootIds(): string[] {
  return runMock.mock.calls.flatMap(([cmd, args]) => {
    if (cmd !== 'efibootmgr') return [];
    const index = (args ?? []).indexOf('-b');
    return index === -1 ? [] : [args![index + 1]!];
  });
}

beforeEach(() => {
  runMock.mockReset();
  runMock.mockResolvedValue({ stdout: '', stderr: '', exit_code: 0, duration_ms: 1 });
  clearOperationsForTests();
  registerSystemOperations();
});

describe('system.forceBootDevice', () => {
  it('prunes every listed entry when firmware reports no BootCurrent', async () => {
    stubBootMenu({ boot_current: null, boot_order: ['0002', '0001', '0000'] });

    await expect(invoke('system.forceBootDevice')).resolves.toEqual({
      boot_current: null,
      boot_order: ['0002', '0001', '0000'],
      entries_removed: 3,
    });
    expect(removedBootIds()).toEqual(['0002', '0001', '0000']);
  });

  it('keeps the currently-booted entry and prunes the stale ones around it', async () => {
    stubBootMenu({ boot_current: '0000', boot_order: ['0002', '0001', '0000'] });

    await expect(invoke('system.forceBootDevice')).resolves.toEqual({
      boot_current: '0000',
      boot_order: ['0002', '0001', '0000'],
      entries_removed: 2,
    });
    expect(removedBootIds()).toEqual(['0002', '0001']);
  });

  it('removes nothing when the boot order is empty', async () => {
    stubBootMenu({ boot_current: '0000', boot_order: [] });

    await expect(invoke('system.forceBootDevice')).resolves.toEqual({
      boot_current: '0000',
      boot_order: [],
      entries_removed: 0,
    });
    expect(removedBootIds()).toEqual([]);
  });

  it('removes nothing when firmware reports no boot order at all', async () => {
    stubBootMenu({ boot_current: '0000', boot_order: null });

    await expect(invoke('system.forceBootDevice')).resolves.toEqual({
      boot_current: '0000',
      boot_order: null,
      entries_removed: 0,
    });
    expect(removedBootIds()).toEqual([]);
  });
});

describe('system.getEfiBootMenu', () => {
  it('parses the boot order efibootmgr reports', async () => {
    runMock.mockImplementation(async (cmd) => {
      if (cmd === 'efibootmgr') return { stdout: 'raw\n', stderr: '', exit_code: 0, duration_ms: 1 };
      return {
        stdout: JSON.stringify({
          boot_current: '0000',
          boot_order: ['0002', '0001', '0000'],
          boot_options: [{ boot_option_reference: 'Boot0001', display_name: 'ubuntu stale' }],
        }),
        stderr: '',
        exit_code: 0,
        duration_ms: 1,
      };
    });

    await expect(invoke('system.getEfiBootMenu')).resolves.toEqual({
      boot_current: '0000',
      boot_order: ['0002', '0001', '0000'],
      boot_options: [{ boot_option_reference: 'Boot0001', display_name: 'ubuntu stale' }],
      boot_next: null,
    });
  });

  it('fails when efibootmgr fails, rather than reporting an empty boot menu', async () => {
    runMock.mockImplementation(async (cmd) => {
      if (cmd === 'efibootmgr') {
        return { stdout: '', stderr: 'EFI variables are not supported on this system.\n', exit_code: 2, duration_ms: 1 };
      }
      return { stdout: '{}', stderr: '', exit_code: 0, duration_ms: 1 };
    });

    await expect(invoke('system.getEfiBootMenu')).rejects.toThrow(
      'efibootmgr failed (exit=2): EFI variables are not supported on this system.',
    );
    expect(runMock.mock.calls.map(([cmd]) => cmd)).toEqual(['efibootmgr']);
  });

  it('fails when jc is not installed', async () => {
    runMock.mockImplementation(async (cmd) => {
      if (cmd === 'efibootmgr') return { stdout: 'raw\n', stderr: '', exit_code: 0, duration_ms: 1 };
      return { stdout: '', stderr: 'jc: not found\n', exit_code: 127, duration_ms: 1 };
    });

    await expect(invoke('system.getEfiBootMenu')).rejects.toThrow('jc --efibootmgr failed (exit=127): jc: not found');
  });
});
