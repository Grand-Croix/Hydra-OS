import { zodResolver } from '@hookform/resolvers/zod';
import { CloudInitTemplateNameSchema, type CloudInitTemplate } from '@repo/api-client';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@repo/ui/components/alert-dialog';
import { Button } from '@repo/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSubmitButton } from '@repo/ui/form/form-submit-button';
import { CloudInitEditor } from '@repo/ui/provision/cloud-init-editor';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

const templateFormSchema = z.object({
  name: CloudInitTemplateNameSchema,
  cloudInit: z.string().min(1, 'Content is required'),
});
type TemplateFormValues = z.infer<typeof templateFormSchema>;

interface CloudInitTemplateDialogProps {
  template: Pick<CloudInitTemplate, 'name' | 'content'>;
  saving: boolean;
  onSave: (body: { name: string; content: string }) => Promise<void>;
  onClose: () => void;
}

/** Renames a saved cloud-init template or edits its YAML; the app supplies the save. */
export function CloudInitTemplateDialog({ template, saving, onSave, onClose }: CloudInitTemplateDialogProps) {
  const form = useForm<TemplateFormValues>({
    resolver: zodResolver(templateFormSchema),
    defaultValues: { name: template.name ?? '', cloudInit: template.content },
  });

  const onSubmit = form.handleSubmit(async ({ name, cloudInit }) => {
    await onSave({ name, content: cloudInit });
    onClose();
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={onSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Edit cloud-init template</DialogTitle>
            <DialogDescription>Saved templates appear in the provision form.</DialogDescription>
          </DialogHeader>
          <FormInput control={form.control} name="name" label="Name" autoFocus />
          <CloudInitEditor control={form.control} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <FormSubmitButton control={form.control} pending={saving}>
              Save Changes
            </FormSubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface DeleteCloudInitTemplateDialogProps {
  template: Pick<CloudInitTemplate, 'name'> | null;
  deleting: boolean;
  onDelete: () => Promise<void>;
  onClose: () => void;
}

export function DeleteCloudInitTemplateDialog({
  template,
  deleting,
  onDelete,
  onClose,
}: DeleteCloudInitTemplateDialogProps) {
  return (
    <AlertDialog open={template !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete template</AlertDialogTitle>
          <AlertDialogDescription>
            Delete <strong>{template?.name ?? 'this template'}</strong>? Provisions already run keep their cloud-init.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={deleting}
            onClick={async () => {
              await onDelete();
              onClose();
            }}
          >
            {deleting ? 'Deleting...' : 'Delete Template'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
