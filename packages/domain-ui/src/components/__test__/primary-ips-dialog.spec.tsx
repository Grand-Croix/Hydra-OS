import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useController, type Control, type FieldValues, type Path } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrimaryIpsDialog, type PrimaryIpInterface } from '../primary-ips-dialog';

vi.mock('@repo/ui/form/form-combobox', () => ({
  FormCombobox: <T extends FieldValues>({
    control,
    name,
    label,
    options,
  }: {
    control: Control<T>;
    name: Path<T>;
    label: string;
    options: { value: string; label: string; description?: string }[];
  }) => {
    const { field } = useController({ control, name });
    return (
      <label>
        {label}
        <select aria-label={label} value={field.value} onChange={(e) => field.onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {[o.label, o.description].filter(Boolean).join(' | ')}
            </option>
          ))}
        </select>
      </label>
    );
  },
}));

const interfaces: PrimaryIpInterface[] = [
  {
    name: 'eth0',
    ipAddresses: [
      { id: 'ip4', address: '10.0.0.5/24', vrf: { name: 'prod' } },
      { id: 'ip6', address: '2001:db8::5/64', vrf: null },
    ],
  },
  { name: 'ipmi0', ipAddresses: [{ id: 'oob', address: '10.9.0.5/24' }] },
];

const optionLabels = (label: string) =>
  within(screen.getByLabelText(label))
    .getAllByRole('option')
    .map((o) => o.textContent);

describe('PrimaryIpsDialog', () => {
  afterEach(cleanup);

  it('offers only the matching family per primary slot and every address for out-of-band', () => {
    render(<PrimaryIpsDialog interfaces={interfaces} current={undefined} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /primary ips/i }));

    expect(optionLabels('Primary IPv4')).toEqual(['None', '10.0.0.5/24 | eth0 · prod', '10.9.0.5/24 | ipmi0']);
    expect(optionLabels('Primary IPv6')).toEqual(['None', '2001:db8::5/64 | eth0']);
    expect(optionLabels('Out-of-band IP')).toHaveLength(4);
  });

  it('seeds the current slots and sends null for a cleared one', async () => {
    const onSave = vi.fn().mockResolvedValue(true);
    render(
      <PrimaryIpsDialog
        interfaces={interfaces}
        current={{
          primaryIp4: { id: 'ip4', address: '10.0.0.5/24', vrf: null, zone: null },
          primaryIp6: null,
          oobIp: { id: 'oob', address: '10.9.0.5/24', vrf: null, zone: null },
        }}
        onSave={onSave}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /primary ips/i }));
    expect(screen.getByLabelText<HTMLSelectElement>('Primary IPv4').value).toBe('ip4');

    fireEvent.change(screen.getByLabelText('Out-of-band IP'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({ primaryIp4Id: 'ip4', primaryIp6Id: null, oobIpId: null }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open when the save fails', async () => {
    const onSave = vi.fn().mockResolvedValue(false);
    render(<PrimaryIpsDialog interfaces={interfaces} current={undefined} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: /primary ips/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
