// Proves the submit guard: with a control the button is disabled for the whole submit, including the
// async-validation window a mutation's `pending` misses; without one the button is left alone.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { FormSubmitButton } from '../form/form-submit-button';

function gate() {
  let open!: () => void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}

function SaveForm({ withControl, onSubmit }: { withControl?: boolean; onSubmit: () => Promise<void> }) {
  const form = useForm({ defaultValues: { name: '' } });
  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <FormSubmitButton control={withControl ? form.control : undefined}>Save</FormSubmitButton>
    </form>
  );
}

describe('FormSubmitButton', () => {
  it('disables itself while the form is submitting when given the control', async () => {
    const submit = gate();
    render(<SaveForm withControl onSubmit={() => submit.closed} />);
    const button = screen.getByRole('button', { name: 'Save' });

    fireEvent.click(button);

    await waitFor(() => expect(button).toBeDisabled());
    submit.open();
    await waitFor(() => expect(button).toBeEnabled());
  });

  it('stays enabled while the form is submitting when no control is given', async () => {
    const submit = gate();
    const onSubmit = vi.fn(() => submit.closed);
    render(<SaveForm onSubmit={onSubmit} />);
    const button = screen.getByRole('button', { name: 'Save' });

    fireEvent.click(button);

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(button).toBeEnabled();
    submit.open();
  });
});
