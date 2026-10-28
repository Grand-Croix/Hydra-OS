import { zodResolver } from '@hookform/resolvers/zod';
import { FormColorPicker } from '@repo/ui/form/form-color-picker';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { z } from 'zod';
import { StoryForm } from '../../lib/rhf';

const meta = {
  title: 'Forms/React Hook Form/FormColorPicker',
  component: FormColorPicker,
  parameters: {
    docs: {
      description: {
        component:
          'ColorPicker bound to react-hook-form via an explicit `control` prop. The field holds bare hex ("f44336") or an empty string; every color field in the app (tags, cables, circuit types, rack roles) uses it.',
      },
    },
  },
} satisfies Meta<typeof FormColorPicker>;

export default meta;
// Render-only stories can't satisfy StoryObj<typeof meta> — the required
// control/name props come from the StoryForm harness, not args.
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <StoryForm defaultValues={{ color: '4caf50' }}>
      {({ control }) => <FormColorPicker control={control} name="color" label="Color" />}
    </StoryForm>
  ),
};

export const Empty: Story = {
  render: () => (
    <StoryForm defaultValues={{ color: '' }}>
      {({ control }) => (
        <FormColorPicker
          control={control}
          name="color"
          label="Color"
          description="Optional. Shown on chips and lists."
        />
      )}
    </StoryForm>
  ),
};

const requiredSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  color: z.string().min(1, 'Pick a color'),
});

export const Required: Story = {
  render: () => (
    <StoryForm defaultValues={{ name: '', color: '' }} resolver={zodResolver(requiredSchema)}>
      {({ control }) => (
        <>
          <FormInput control={control} name="name" label="Tag name" placeholder="Cabling Red" />
          <FormColorPicker control={control} name="color" label="Color" description="Submit empty to see the error." />
          <FormSubmitButton>Create tag</FormSubmitButton>
        </>
      )}
    </StoryForm>
  ),
};
