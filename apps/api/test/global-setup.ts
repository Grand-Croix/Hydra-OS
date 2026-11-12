import './e2e-env';

export default async function setup(): Promise<void> {
  const { runHubPreflight } = await import('../src/common/bootstrap/hub-preflight');
  await runHubPreflight({ applyPluginMigrations: true });
}
