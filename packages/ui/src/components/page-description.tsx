import { useMatches } from '@tanstack/react-router';

interface DescribedStaticData {
  description?: string | ((loaderData: unknown) => string);
}

/** Renders the deepest matched route's `staticData.description` under the page header. */
export function PageDescription() {
  const matches = useMatches();
  const match = [...matches].reverse().find((m) => {
    const staticData: DescribedStaticData = m.staticData;
    return staticData.description !== undefined;
  });
  if (!match) return null;
  const staticData: DescribedStaticData = match.staticData;
  const desc = staticData.description;
  const text = typeof desc === 'function' ? desc(match.loaderData) : desc;
  return <p className="text-text-dim mb-3 truncate font-mono text-xs">{text}</p>;
}
