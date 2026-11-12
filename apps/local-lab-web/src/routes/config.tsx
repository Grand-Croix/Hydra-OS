import { createFileRoute, Outlet, useLocation } from '@tanstack/react-router';

import { ApplyPanel } from '@/components/config/apply-panel';
import { ApplyProvider } from '@/lib/apply-context';
import { ConfigDraftProvider } from '@/lib/config-draft';

/** Layout for every /config page. What is outstanding is server-side and identical on all of them, so
 *  it is answered — and applied — once here; each page keeps its own save control for its own form. */
function ConfigLayout() {
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <ConfigDraftProvider scope={pathname}>
      <ApplyProvider>
        {/* space-y, not gap: ApplyPanel renders nothing on a clean stack and a gap would still show */}
        <div className="flex h-full min-h-0 flex-col space-y-4">
          <ApplyPanel />
          <div className="min-h-0 flex-1">
            <Outlet />
          </div>
        </div>
      </ApplyProvider>
    </ConfigDraftProvider>
  );
}

export const Route = createFileRoute('/config')({ component: ConfigLayout });
