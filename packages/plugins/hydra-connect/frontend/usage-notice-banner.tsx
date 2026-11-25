import type { AppBannerSlotProps } from '@hydrahost/plugin-sdk';
import { Alert, AlertDescription, AlertTitle } from '@repo/ui/components/alert';
import { Button } from '@repo/ui/components/button';
import { useQueryClient } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';

import { HYDRA_CONNECT_README_URL, PRIVACY_POLICY_URL, hydraConnectQueryKeys, tsr } from './client';

export function UsageNoticeBanner({ organizationId }: AppBannerSlotProps) {
  const queryClient = useQueryClient();
  const statusQuery = tsr.hydraConnectGetStatus.useQuery({
    queryKey: hydraConnectQueryKeys.status(organizationId),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  const dismiss = tsr.hydraConnectDismissUsageNotice.useMutation({
    onSuccess: () => queryClient.invalidateQueries({ queryKey: hydraConnectQueryKeys.all }),
  });

  const status = statusQuery.data?.status === 200 ? statusQuery.data.body : null;
  if (!status?.enabled || status.usageNoticeDismissedAt) return null;

  return (
    <Alert className="border-l-accent mb-4 border-l-2" data-testid="hydra-connect-usage-notice">
      <BarChart3 className="h-4 w-4" />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <AlertTitle>Your install helps shape Hydra OS</AlertTitle>
          <AlertDescription>
            <p>
              Hydra OS shares usage data with Hydra Host. It helps us fix bugs, guide the roadmap, and share aggregated
              market insights, opt-out anytime.
            </p>
            <div className="text-accent mt-2 flex gap-2">
              <a href={PRIVACY_POLICY_URL} target="_blank" rel="noreferrer" className="underline">
                Privacy Policy
              </a>
              <span aria-hidden="true">|</span>
              <a href={HYDRA_CONNECT_README_URL} target="_blank" rel="noreferrer" className="underline">
                Readme
              </a>
            </div>
          </AlertDescription>
        </div>
        <Button
          size="sm"
          className="shrink-0"
          disabled={dismiss.isPending}
          title="Hides this notice for every operator"
          onClick={() => dismiss.mutate({ body: {} })}
        >
          Got it
        </Button>
      </div>
    </Alert>
  );
}
