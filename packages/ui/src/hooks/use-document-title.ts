import { useEffect, useState } from 'react';

let defaultSuffix = 'Platform';
let nextOrder = 0;
let baseTitle: string | null = null;
const registeredTitles = new Map<number, string>();

export function setDocumentTitleSuffix(suffix: string): void {
  defaultSuffix = suffix;
}

function applyDocumentTitle() {
  if (registeredTitles.size === 0) {
    if (baseTitle !== null) document.title = baseTitle;
    baseTitle = null;
    return;
  }
  const innermost = Math.max(...registeredTitles.keys());
  document.title = registeredTitles.get(innermost) ?? document.title;
}

// A parent's effect runs after its children's and would overwrite a nested page's title, so render
// order ranks nesting instead: the innermost (latest rendered) mounted caller owns document.title.
export function useDocumentTitle(title: string, suffix: string = defaultSuffix) {
  const [order] = useState(() => ++nextOrder);
  const formatted = title ? `${title} | ${suffix}` : suffix;

  useEffect(() => {
    if (registeredTitles.size === 0) baseTitle = document.title;
    registeredTitles.set(order, formatted);
    applyDocumentTitle();
    return () => {
      registeredTitles.delete(order);
      applyDocumentTitle();
    };
  }, [order, formatted]);
}
