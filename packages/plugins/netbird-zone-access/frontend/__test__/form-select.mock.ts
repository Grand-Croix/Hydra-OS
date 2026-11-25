import * as React from 'react';
import { useController, type Control, type FieldValues } from 'react-hook-form';

interface NativeSelectProps {
  control: Control<FieldValues>;
  name: string;
  label: string;
  options: { label: string; value: string }[];
  placeholder?: string;
}

export function FormSelect({ control, name, label, options, placeholder }: NativeSelectProps) {
  const { field } = useController({ control, name });
  return React.createElement(
    'select',
    {
      'aria-label': label,
      value: typeof field.value === 'string' ? field.value : '',
      onChange: (event: { target: { value: string } }) => field.onChange(event.target.value),
    },
    React.createElement('option', { value: '' }, placeholder ?? ''),
    ...options.map((option) => React.createElement('option', { key: option.value, value: option.value }, option.label)),
  );
}
