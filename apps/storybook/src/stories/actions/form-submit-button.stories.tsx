import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { StoryForm } from '../../lib/rhf';

const meta = {
  title: 'Actions/FormSubmitButton',
  component: FormSubmitButton,
  parameters: {
    docs: {
      description: {
        component:
          'A type="submit" Button with a built-in loading spinner. No react-hook-form context is required — `pending` is a plain prop; pass your mutation/formState pending flag and the button disables itself and shows the spinner. Inside a react-hook-form form, also pass the form\'s `control`: the button then stays disabled from the moment the submit starts, covering the async-validation window before a mutation\'s `pending` flips, so a double click cannot submit twice.',
      },
    },
  },
  args: { children: 'Save changes' },
} satisfies Meta<typeof FormSubmitButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pending: Story = {
  args: { pending: true },
};

export const Disabled: Story = {
  args: { disabled: true },
};

// Render-only stories can't satisfy StoryObj<typeof meta> — the control comes
// from the StoryForm harness, not args. The resolver is deliberately slow so the
// validation window the `control` prop guards is long enough to see and click into.
export const WithControl: StoryObj = {
  render: () => (
    <StoryForm
      defaultValues={{ name: '' }}
      resolver={async (values) => {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return { values, errors: {} };
      }}
    >
      {({ control }) => <FormSubmitButton control={control}>Save changes</FormSubmitButton>}
    </StoryForm>
  ),
};
