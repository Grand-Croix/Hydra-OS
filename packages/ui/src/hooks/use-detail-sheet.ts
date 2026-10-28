import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { SHEET_ANIMATION_DURATION_MS } from '../components/sheet';
import { navigatePreservingSearch } from '../components/utils';

/** Drives a sheet rendered by a child route: opens on mount, closes by navigating back to `to` minus `searchKey`. */
export function useDetailSheet({ to, searchKey }: { to: string; searchKey: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    setOpen(true);
    return () => clearTimeout(closeTimer.current);
  }, []);

  const closeSheet = () => {
    setOpen(false);
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(
      () =>
        navigatePreservingSearch(navigate, {
          to,
          search: ({ [searchKey]: _, ...rest }) => rest,
        }),
      SHEET_ANIMATION_DURATION_MS,
    );
  };

  return { open, closeSheet };
}
