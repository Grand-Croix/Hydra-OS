// TanStack Router starts each navigation with document.startViewTransition and drops the
// returned ViewTransition, so a skipped transition (a newer navigation, or a hidden tab)
// leaves its `ready` rejection unhandled and error reporters log it. A skip only drops the
// animation; a failing update callback still rejects `finished` and `updateCallbackDone`.
export function handleSkippedViewTransitions(doc: Document): void {
  if (typeof doc.startViewTransition !== 'function') return;
  const start = doc.startViewTransition.bind(doc);
  doc.startViewTransition = (...args) => {
    const transition = start(...args);
    transition.ready.catch(() => undefined);
    return transition;
  };
}
