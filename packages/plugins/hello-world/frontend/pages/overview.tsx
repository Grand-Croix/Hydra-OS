import { queryOptions, useQuery } from '@tanstack/react-query';

import { pluginClient } from '../client';
import { PageShell } from '../page-shell';
import { definePluginRoute } from '../router';

const greetingsQuery = queryOptions({
  queryKey: ['hello-world', 'greetings'],
  queryFn: async () => {
    const res = await pluginClient.helloWorldListGreetings();
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    return res.body;
  },
});

export const Route = definePluginRoute('/')({
  loader: ({ context: { queryClient } }) => queryClient.ensureQueryData(greetingsQuery),
  component: OverviewPage,
});

// reads the query and not the loader data: the host also renders this page as the root route, where no loader ran
export function OverviewPage() {
  const { data: greetings, error } = useQuery(greetingsQuery);

  return (
    <PageShell current="/">
      <p style={{ opacity: 0.7, fontSize: '0.9375rem', marginBottom: '1.5rem', lineHeight: 1.5 }}>
        The greetings below come from the plugin's own Postgres schema (<code>plugin_hello_world.greetings</code>) via
        the plugin's own ts-rest endpoint at <code>/api/v1/plugins/hello-world/greetings</code>. The loader of this
        route reads them before the page renders.
      </p>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, marginBottom: '0.75rem' }}>Greetings</h2>
      {error ? (
        <p style={{ color: 'crimson', fontSize: '0.875rem', margin: 0 }}>Failed to load: {error.message}</p>
      ) : greetings === undefined ? (
        <p style={{ fontSize: '0.875rem', opacity: 0.6, margin: 0 }}>Loading…</p>
      ) : greetings.length === 0 ? (
        <p style={{ fontSize: '0.875rem', opacity: 0.6, margin: 0 }}>No greetings recorded yet.</p>
      ) : (
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            border: '1px solid var(--border, #d4d4d8)',
            borderRadius: '0.5rem',
            overflow: 'hidden',
          }}
        >
          {greetings.map((g, i) => (
            <li
              key={g.id}
              style={{
                padding: '0.75rem 1rem',
                borderTop: i === 0 ? 'none' : '1px solid var(--border, #d4d4d8)',
                fontSize: '0.9375rem',
              }}
            >
              {g.message}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
