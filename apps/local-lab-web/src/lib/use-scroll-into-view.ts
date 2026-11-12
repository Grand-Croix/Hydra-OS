import { useEffect } from 'react';

/** The router scrolls to a hash only at navigation, while most config targets mount after their data
 *  loads. So the target scrolls itself when it mounts and the hash names it. */
export function useScrollIntoViewOnMount(id: string): void {
  useEffect(() => {
    if (decodeURIComponent(window.location.hash.slice(1)) !== id) return;
    document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [id]);
}
