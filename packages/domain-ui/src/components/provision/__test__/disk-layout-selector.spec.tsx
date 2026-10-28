import { render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DiskLayoutSelector,
  NO_DISK_LAYOUT_MESSAGE,
  type StorageLayouts,
  validateDiskLayoutPresence,
} from '../disk-layout-selector';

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
