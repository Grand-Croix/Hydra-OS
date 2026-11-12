import { Loader2 } from 'lucide-react';
import { useFormState, type Control, type FieldValues } from 'react-hook-form';
import { Button, type ButtonProps } from '../button';

interface FormSubmitButtonProps<T extends FieldValues = FieldValues> extends Omit<ButtonProps, 'type'> {
  pending?: boolean;
  /** Pass the form's control to also disable for the validation window: a mutation's `pending` only flips once the async resolver settles, so without it a second click lands first and submits twice. */
  control?: Control<T>;
}

function FormSubmitButton<T extends FieldValues = FieldValues>({ control, ...props }: FormSubmitButtonProps<T>) {
  return control ? <SubmittingAwareButton control={control} {...props} /> : <SubmitButton {...props} />;
}

function SubmittingAwareButton<T extends FieldValues>({
  control,
  disabled,
  ...props
}: Omit<FormSubmitButtonProps<T>, 'control'> & { control: Control<T> }) {
  const { isSubmitting } = useFormState({ control });
  return <SubmitButton disabled={isSubmitting || disabled} {...props} />;
}

function SubmitButton({ pending = false, disabled, children, ...buttonProps }: Omit<FormSubmitButtonProps, 'control'>) {
  return (
    <Button type="submit" disabled={pending || disabled} {...buttonProps}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </Button>
  );
}

export { FormSubmitButton, type FormSubmitButtonProps };
