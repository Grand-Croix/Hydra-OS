import { render, screen } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { FormInput } from '../form/form-input';
import { FormSelect } from '../form/form-select';

function RoleForm({ label }: { label: string }) {
  const { control } = useForm({ defaultValues: { roleId: '' } });
  return <FormSelect control={control} name="roleId" label={label} options={[{ label: 'Admin', value: 'admin' }]} />;
}

function EmailForm({ label }: { label: string }) {
  const { control } = useForm({ defaultValues: { email: '' } });
  return <FormInput control={control} name="email" label={label} />;
}

describe('form fields that share a name across forms', () => {
  it('names each select by its own label', () => {
    render(
      <>
        <RoleForm label="Row role" />
        <RoleForm label="Invite role" />
      </>,
    );

    const row = screen.getByRole('combobox', { name: 'Row role' });
    const invite = screen.getByRole('combobox', { name: 'Invite role' });
    expect(row).not.toBe(invite);
  });

  it('names each input by its own label', () => {
    render(
      <>
        <EmailForm label="Work email" />
        <EmailForm label="Billing email" />
      </>,
    );

    expect(screen.getByLabelText('Work email')).not.toBe(screen.getByLabelText('Billing email'));
  });
});
