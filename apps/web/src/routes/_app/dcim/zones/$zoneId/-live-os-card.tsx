import { zodResolver } from '@hookform/resolvers/zod';
import { LiveOsSlugSchema } from '@repo/api-client';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { FormSelect } from '@repo/ui/form/form-select';
import { useQueryClient } from '@tanstack/react-query';
import { Disc } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { tsr } from '~/lib/api';

const liveOsFormSchema = z.object({ liveOs: z.union([z.literal(''), LiveOsSlugSchema]) });
type LiveOsFormData = z.infer<typeof liveOsFormSchema>;

export function LiveOsCard({ zoneId }: { zoneId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['zone', zoneId, 'live-os'];
  const { data, isPending, isError } = tsr.getZoneLiveOs.useQuery({ queryKey, queryData: { params: { zoneId } } });
  const updateMutation = tsr.updateZoneLiveOs.useMutation();
  const liveOs = data?.status === 200 ? data.body : null;

  const { control, handleSubmit, reset } = useForm<LiveOsFormData>({
    resolver: zodResolver(liveOsFormSchema),
    defaultValues: { liveOs: '' },
  });

  useEffect(() => {
    if (liveOs) reset({ liveOs: liveOs.liveOs ?? '' });
  }, [liveOs, reset]);

  if (isPending) return <Skeleton className="h-40" />;

  if (isError || !liveOs) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-destructive">Failed to load the live OS setting. Try refreshing the page.</p>
        </CardContent>
      </Card>
    );
  }

  const nameOf = (slug: string) => liveOs.options.find((option) => option.slug === slug)?.name ?? slug;
  const options = liveOs.options.map((option) => ({ label: option.name, value: option.slug }));

  const onSubmit = async (formData: LiveOsFormData) => {
    try {
      const res = await updateMutation.mutateAsync({
        params: { zoneId },
        body: { liveOs: formData.liveOs === '' ? null : formData.liveOs },
      });
      if (res.status === 200) {
        toast.success('Live OS updated');
        await queryClient.invalidateQueries({ queryKey });
      } else {
        toast.error('Failed to update the live OS.');
      }
    } catch {
      toast.error('Failed to update the live OS.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Disc className="h-5 w-5" />
          Live OS
        </CardTitle>
        <CardDescription>
          The image this zone&apos;s servers boot for commissioning, discovery, provisioning, wipes and rescue when they
          have no live OS of their own. Unknown machines that PXE-boot here use it too.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <FormSelect
            control={control}
            name="liveOs"
            label="Default live OS"
            options={options}
            clearable
            placeholder={`Platform default (${nameOf(liveOs.platformDefault)})`}
            description="Saving republishes the boot records of the servers that use this default."
          />
          <Button type="submit" disabled={updateMutation.isPending}>
            {updateMutation.isPending ? 'Saving...' : 'Save Live OS'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
