import { type CustomizationLayer } from '@repo/api-client';
import { render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { CustomizationLayers } from '../customization-layers';

const NOBLE_CUDA_FOOTNOTE = '* CUDA 12.2 not available for Ubuntu 24.04 (Noble)';
const NOBLE_DRIVER_FOOTNOTE = '† Driver 535 not available on Noble — pick a higher driver for CUDA 11.8 / 12.1';

const layers: CustomizationLayer[] = [
  {
    slug: 'gpuDriver',
    name: 'GPU Driver',
    selectionType: 'SINGLE_SELECT',
    options: [{ value: 'nvidia-driver-580', label: 'NVIDIA Driver 580', availability: null, relations: [] }],
  },
];

function Harness({ operatingSystem }: { operatingSystem: string }) {
  const { control, setValue, getValues } = useForm({ defaultValues: { operatingSystem, customizations: {} } });
  return (
    <CustomizationLayers
      data={{ layers }}
      control={control}
      setValue={setValue}
      getValues={getValues}
      osFieldName="operatingSystem"
      customizationsFieldName="customizations"
    />
  );
}

describe('CustomizationLayers compatibility reference', () => {
  it('shows the Noble footnotes for the ubuntu-24.04 base slug the catalog emits', () => {
    render(<Harness operatingSystem="ubuntu-24.04" />);

    expect(screen.getByText(NOBLE_CUDA_FOOTNOTE)).toBeInTheDocument();
    expect(screen.getByText(NOBLE_DRIVER_FOOTNOTE)).toBeInTheDocument();
    expect(screen.getByText('12.2 *')).toBeInTheDocument();
  });

  it.each(['ubuntu-22.04', 'debian-12'])('shows no Noble footnote on the %s base', (operatingSystem) => {
    render(<Harness operatingSystem={operatingSystem} />);

    expect(screen.getByText('Compatibility Reference')).toBeInTheDocument();
    expect(screen.queryByText(NOBLE_CUDA_FOOTNOTE)).not.toBeInTheDocument();
    expect(screen.queryByText(NOBLE_DRIVER_FOOTNOTE)).not.toBeInTheDocument();
  });
});
