/** `useNavigate` narrowed to search-only updates, for hooks shared by routes with different search schemas. */
export type NavigateWithSearch = (opts: {
  search: (prev: Record<string, unknown>) => Record<string, unknown>;
  replace?: boolean;
}) => Promise<void> | void;
