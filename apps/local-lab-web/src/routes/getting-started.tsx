import { createFileRoute } from '@tanstack/react-router';
import { BookOpen, ExternalLink } from 'lucide-react';

import { appLinkUrl } from '@/features/config/baremetal-status';
import { tsr } from '@/lib/api';
import { usePoll } from '@/lib/use-poll';

const GUIDE_PATH = '/self-host/docker-compose';
const DOCS_KNOB = 'stack.docs.enable';

export function GettingStartedPage() {
  const q = tsr.listAppLinks.useQuery({ queryKey: ['app-links'], refetchInterval: usePoll(5000) });
  const links = q.data?.status === 200 ? q.data.body : null;
  const docs = links?.find((l) => l.id === 'docs');
  const docsUrl = links ? appLinkUrl(links, 'docs') : null;
  const failed = q.isError || (q.data !== undefined && q.data.status !== 200);

  return (
    <div className="mx-auto max-w-3xl space-y-5 font-mono">
      <div className="flex items-center gap-2">
        <BookOpen className="text-accent size-5" />
        <h1 className="text-text-primary text-xl font-bold tracking-tight">Get started</h1>
      </div>

      <p className="text-text-muted text-sm">
        The self-hosting guide lives in the docs site. It covers Docker Compose bring-up of the hub and a bridge, TLS,
        zones and registration tokens, per-zone Redis ACLs, and the hardening checklist. It stays in one place instead
        of a second copy here.
      </p>

      {q.isLoading ? (
        <p className="text-text-muted text-sm">loading…</p>
      ) : failed ? (
        <p className="text-status-offline text-sm">
          Couldn't find the docs site. Check that the control-center API is reachable.
        </p>
      ) : !docs || !docsUrl ? (
        <p className="text-text-muted text-sm">
          This stack lists no docs process. It runs when <code className="text-accent">{DOCS_KNOB}</code> is true: check
          the knob on the Advanced config page, then apply it (a full stack restart).
        </p>
      ) : !docs.ready ? (
        <p className="text-text-muted text-sm">
          The docs site is starting. Its first page compiles the guides, which can take a minute; the link appears here
          when it is ready.
        </p>
      ) : (
        <a
          href={`${docsUrl}${GUIDE_PATH}`}
          target="_blank"
          rel="noreferrer"
          className="border-border-dim text-text-primary hover:bg-hover-bg inline-flex items-center gap-2 rounded border px-3 py-2 text-sm"
        >
          <ExternalLink className="size-4" />
          Open the self-hosting guide
        </a>
      )}
    </div>
  );
}

export const Route = createFileRoute('/getting-started')({ component: GettingStartedPage });
