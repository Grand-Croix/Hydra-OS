import { PageShell } from '../page-shell';
import { definePluginRoute } from '../router';

export const Route = definePluginRoute('/about')({ component: AboutPage });

function AboutPage() {
  return (
    <PageShell current="/about">
      <div style={{ lineHeight: 1.6 }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, marginBottom: '0.75rem' }}>About this plugin</h2>
        <p style={{ opacity: 0.7, fontSize: '0.9375rem' }}>
          <code>@hydrahost/plugin-hello-world</code> is the reference plugin for the Hydra OS plugin system. It
          exercises every layer of the contract:
        </p>
        <ul style={{ opacity: 0.7, fontSize: '0.9375rem', paddingLeft: '1.5rem' }}>
          <li>
            Database — owns the <code>plugin_hello_world</code> Postgres schema with a SQL migration.
          </li>
          <li>Backend — NestJS module with a Zod-validated service.</li>
          <li>Contract — ts-rest fragment merged into the host's OpenAPI.</li>
          <li>
            Config — typed <code>messagePrefix</code> setting injected via <code>getPluginConfigToken</code>.
          </li>
          <li>Frontend — slot widget (dashboard) + sidebar nav entries + a route table.</li>
          <li>
            Routes — the page you're on (<code>/about</code>) is a lazy entry of the route table. Its code loads on the
            first visit.
          </li>
        </ul>
        <p style={{ opacity: 0.7, fontSize: '0.9375rem' }}>
          Read the source at <code>packages/plugins/hello-world/</code> to see the full pattern.
        </p>
      </div>
    </PageShell>
  );
}
