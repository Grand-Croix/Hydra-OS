import { zodResolver } from '@hookform/resolvers/zod';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DiskLayoutSelector,
  getDefaultDiskLayouts,
  NO_DISK_LAYOUT_MESSAGE,
  type StorageLayouts,
  validateDiskLayoutPresence,
} from '../disk-layout-selector';
import { ProvisionAdvancedSettings } from '../provision-advanced-settings';

const schema = z
  .object({ diskLayouts: z.array(z.object({ config: z.string() })) })
  .superRefine((data, ctx) => validateDiskLayoutPresence(data.diskLayouts, ctx));

function Harness({ storageLayouts }: { storageLayouts: StorageLayouts }) {
  const { control, setValue } = useForm({ defaultValues: { diskLayouts: [] } });
  return <DiskLayoutSelector storageLayouts={storageLayouts} control={control} setValue={setValue} />;
}

describe('validateDiskLayoutPresence', () => {
  it('rejects an empty disk layout list with the no-layout message', () => {
    const result = schema.safeParse({ diskLayouts: [] });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toEqual([
      expect.objectContaining({ path: ['diskLayouts'], message: NO_DISK_LAYOUT_MESSAGE }),
    ]);
  });

  it('accepts a list with one layout', () => {
    expect(schema.safeParse({ diskLayouts: [{ config: 'lvm' }] }).success).toBe(true);
  });
});

describe('DiskLayoutSelector', () => {
  it('says no disk layout was discovered when the server has none', () => {
    render(<Harness storageLayouts={{ configs: [], default: {} }} />);

    expect(screen.getByText(NO_DISK_LAYOUT_MESSAGE)).toBeInTheDocument();
  });
});

const MOUNTPOINTS_UNIQUE = 'Mountpoints must be unique across all disk layouts';

const twoGroups: StorageLayouts = {
  configs: ['g1', 'g2'].map((name) => ({
    disks: [{ name: `${name}-disk` }],
    disk_type: 'ssd',
    capabilities: ['lvm'],
    num_disks: 1,
    size_per_disk: 1_000_000_000_000,
    disk_group_name: name,
    file_systems: ['ext4'],
  })),
  default: {
    os_disks_group: { config: 'lvm', file_system: 'ext4', group: 'g1', mountpoint: '/' },
    data_disks_groups: [{ config: 'lvm', file_system: 'ext4', group: 'g2', mountpoint: '/' }],
  },
};

// Same array-level rule as the provision forms: the issue lands on the array itself, which
// react-hook-form files under `errors.diskLayouts.root` once the row fields are registered.
const uniqueMountpointsSchema = z
  .object({ diskLayouts: z.array(z.object({ mountpoint: z.string() })) })
  .superRefine((data, ctx) => {
    const mountpoints = data.diskLayouts.map((l) => l.mountpoint);
    if (new Set(mountpoints).size !== mountpoints.length) {
      ctx.addIssue({ code: 'custom', message: MOUNTPOINTS_UNIQUE, path: ['diskLayouts'] });
    }
  });

function SubmitHarness({ advanced }: { advanced: boolean }) {
  const { control, setValue, handleSubmit } = useForm({
    resolver: zodResolver(uniqueMountpointsSchema),
    defaultValues: { diskLayouts: getDefaultDiskLayouts(twoGroups) },
  });
  return (
    <form onSubmit={handleSubmit(() => {})}>
      {advanced ? (
        <ProvisionAdvancedSettings storageLayouts={twoGroups} control={control} setValue={setValue} />
      ) : (
        <DiskLayoutSelector storageLayouts={twoGroups} control={control} setValue={setValue} />
      )}
      <button type="submit">Provision</button>
    </form>
  );
}

describe('disk layout array-level errors', () => {
  afterEach(cleanup);

  it('shows the error in the Disk Layouts card on submit', async () => {
    render(<SubmitHarness advanced={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Provision' }));

    expect(await screen.findByText(MOUNTPOINTS_UNIQUE)).toBeInTheDocument();
  });

  it('lists the error under Disk Configuration while advanced settings are collapsed', async () => {
    render(<SubmitHarness advanced />);

    fireEvent.click(screen.getByRole('button', { name: 'Provision' }));

    const box = (await screen.findByText('Advanced settings have validation errors:')).parentElement;
    expect(box).toHaveTextContent('Disk Configuration:');
    expect(box).toHaveTextContent(MOUNTPOINTS_UNIQUE);
  });
});
