import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { Input } from '@repo/ui/components/input';
import { Label } from '@repo/ui/components/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@repo/ui/components/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@repo/ui/components/tabs';
import { Textarea } from '@repo/ui/components/textarea';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { unwrapErrorMessage } from '@repo/utils';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/stacks/create')({
  staticData: { breadcrumb: 'New' },
  component: CreateStackPage,
});

interface ValidationView {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

function CreateStackPage() {
  useDocumentTitle('New Stack');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<'yaml' | 'image'>('yaml');
  const [yaml, setYaml] = useState('');
  const [image, setImage] = useState('');
  const [validation, setValidation] = useState<ValidationView | null>(null);

  // OCI images bake their data center into stack.yaml; a modal lets the operator
  // override it at submit time by picking one of the org's data centers.
  const [zoneDialogOpen, setZoneDialogOpen] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState('');

  const zones = tsr.getZones.useQuery({
    queryKey: ['zones', 'stack-create'],
    queryData: { query: { pageSize: 100 } },
  });
  const dataCenters = zones.data?.status === 200 ? zones.data.body.data : [];

  const validate = tsr.validateStack.useMutation({ meta: { silent: true } });
  const create = tsr.createStack.useMutation({ meta: { successMessage: 'Stack admitted' } });

  const body = mode === 'yaml' ? { yaml } : { image };
  const canSubmit = mode === 'yaml' ? yaml.trim().length > 0 : image.trim().length > 0;

  const onValidate = async () => {
    try {
      const res = await validate.mutateAsync({ body });
      if (res.status === 200) setValidation(res.body);
    } catch (error) {
      setValidation({ ok: false, errors: [unwrapErrorMessage(error, 'Validation request failed')], warnings: [] });
    }
  };

  const submitCreate = async (submitBody: { yaml?: string; image?: string; zoneId?: string }) => {
    try {
      const res = await create.mutateAsync({ body: submitBody });
      if (res.status === 201) {
        await queryClient.invalidateQueries({ queryKey: ['stacks'] });
        void navigate({ to: '/stacks/$stackId', params: { stackId: res.body.id } });
      }
    } catch (error) {
      setValidation({ ok: false, errors: [unwrapErrorMessage(error, 'Stack creation failed')], warnings: [] });
    }
  };

  const onCreate = async () => {
    // OCI image: pick the data center first (overrides the image's baked value).
    if (mode === 'image') {
      setZoneDialogOpen(true);
      return;
    }
    await submitCreate({ yaml });
  };

  const onConfirmZone = async () => {
    await submitCreate({ image, zoneId: selectedZoneId });
    setZoneDialogOpen(false);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>New Stack</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Tabs value={mode} onValueChange={(v) => setMode(v === 'image' ? 'image' : 'yaml')}>
            <TabsList>
              <TabsTrigger value="yaml">YAML</TabsTrigger>
              <TabsTrigger value="image">OCI Image</TabsTrigger>
            </TabsList>
            <TabsContent value="yaml" className="space-y-2">
              <Label htmlFor="stack-yaml">Stack spec (YAML)</Label>
              <Textarea
                id="stack-yaml"
                value={yaml}
                onChange={(e) => setYaml(e.target.value)}
                spellCheck={false}
                className="h-96 font-mono text-xs"
                placeholder={
                  'apiVersion: stack.hydrahost.com/v1alpha1\nkind: Stack\nmetadata:\n  name: my-stack\nspec:\n  hosts: [...]\n  roles: [...]'
                }
              />
            </TabsContent>
            <TabsContent value="image" className="space-y-2">
              <Label htmlFor="stack-image">OCI image reference</Label>
              <Input
                id="stack-image"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder="oci://registry.example.com/hello-stack@sha256:…"
              />
              <p className="text-muted-foreground text-sm">
                The reconciler pulls the image, reads its <code>stack.yaml</code>, and admits it. You’ll pick the target
                data center when you create it.
              </p>
            </TabsContent>
          </Tabs>

          {validation && (
            <div
              className={`rounded-md border p-3 text-sm ${
                validation.ok
                  ? 'border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-900/20 dark:text-green-300'
                  : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-900/20 dark:text-red-300'
              }`}
            >
              <p className="font-medium">{validation.ok ? 'Valid ✓' : 'Validation failed'}</p>
              {validation.errors.map((e, i) => (
                <p key={`e-${i}`} className="mt-1">
                  error: {e}
                </p>
              ))}
              {validation.warnings.map((w, i) => (
                <p key={`w-${i}`} className="text-muted-foreground mt-1">
                  warning: {w}
                </p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!canSubmit || validate.isPending}
          onClick={() => void onValidate()}
        >
          {validate.isPending ? 'Validating…' : 'Validate'}
        </Button>
        <Button type="button" disabled={!canSubmit || create.isPending} onClick={() => void onCreate()}>
          {create.isPending ? 'Creating…' : 'Create Stack'}
        </Button>
        <Button type="button" variant="ghost" onClick={() => void navigate({ to: '/stacks' })}>
          Cancel
        </Button>
      </div>

      <Dialog open={zoneDialogOpen} onOpenChange={setZoneDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Select data center</DialogTitle>
            <DialogDescription>
              Choose the data center to deploy this image’s stack into. This overrides any data center baked into the
              image.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="stack-datacenter">Data center</Label>
            <Select value={selectedZoneId} onValueChange={setSelectedZoneId}>
              <SelectTrigger id="stack-datacenter">
                <SelectValue placeholder="Select a data center" />
              </SelectTrigger>
              <SelectContent>
                {dataCenters.map((dc) => (
                  <SelectItem key={dc.id} value={dc.id}>
                    {dc.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {dataCenters.length === 0 && (
              <p className="text-muted-foreground text-sm">
                No data centers found for your organization. Create one first.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setZoneDialogOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={!selectedZoneId || create.isPending} onClick={() => void onConfirmZone()}>
              {create.isPending ? 'Creating…' : 'Create Stack'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
