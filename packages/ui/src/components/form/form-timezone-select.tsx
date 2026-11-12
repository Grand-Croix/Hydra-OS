import type { Control, FieldValues, Path } from 'react-hook-form';
import { FormSelect } from './form-select';

// Intl.supportedValuesOf omits these valid ids, and a browser on a UTC clock resolves its zone to 'UTC'
const UTC_TIMEZONES = ['UTC', 'Etc/UTC', 'GMT', 'Etc/GMT'];
const TIMEZONE_OPTIONS = [...new Set([...Intl.supportedValuesOf('timeZone'), ...UTC_TIMEZONES])]
  .sort()
  .map((tz) => ({ label: tz, value: tz }));

interface FormTimezoneSelectProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label?: string;
  description?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
}

function FormTimezoneSelect<T extends FieldValues>({ label = 'Timezone', ...props }: FormTimezoneSelectProps<T>) {
  return <FormSelect {...props} label={label} options={TIMEZONE_OPTIONS} placeholder="Select a timezone" />;
}

export { FormTimezoneSelect, TIMEZONE_OPTIONS };
