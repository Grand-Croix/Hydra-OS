import { useId } from 'react';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import { ColorPicker } from '../color-picker';
import { Field, FieldDescription, FieldError, FieldLabel } from '../field';

interface FormColorPickerProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  description?: string;
  className?: string;
}

/** ColorPicker bound to react-hook-form. The field holds bare hex, or an empty string for no color. */
function FormColorPicker<T extends FieldValues>({
  control,
  name,
  label,
  description,
  className,
}: FormColorPickerProps<T>) {
  const id = useId();
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid} className={className}>
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <ColorPicker id={id} value={field.value ?? ''} onChange={field.onChange} aria-invalid={fieldState.invalid} />
          {description && <FieldDescription>{description}</FieldDescription>}
          {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
        </Field>
      )}
    />
  );
}

export { FormColorPicker };
