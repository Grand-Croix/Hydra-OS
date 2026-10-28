import { Combobox } from '@repo/ui/components/combobox';

export type UpdateSearch = (updater: (prev: Record<string, unknown>) => Record<string, unknown>) => void;

/** A non-empty string search param, or undefined. */
export const searchText = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

interface UrlFilterProps {
  name: string;
  value: string | undefined;
  allLabel: string;
  options: { value: string; label: string }[];
  updateSearch: UpdateSearch;
  /** Server-side search: the caller filters, so the combobox stops filtering client-side. */
  onSearchChange?: (search: string) => void;
}

const ALL = 'all';

/** A list toolbar filter kept in the URL; "All …" clears it and any change returns to page 1. */
export function UrlFilter({ name, value, allLabel, options, updateSearch, onSearchChange }: UrlFilterProps) {
  return (
    <Combobox
      options={[{ value: ALL, label: allLabel }, ...options]}
      value={value ?? ALL}
      setValue={(next) =>
        updateSearch((prev) => ({ ...prev, [name]: next && next !== ALL ? next : undefined, page: undefined }))
      }
      placeholder={allLabel}
      triggerClassName="w-[190px]"
      hideIcon
      onSearchChange={onSearchChange}
      shouldFilter={!onSearchChange}
    />
  );
}
