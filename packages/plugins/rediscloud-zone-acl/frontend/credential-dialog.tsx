import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@repo/ui/components/dialog';

import type { ZoneAclCredential } from '../schemas';

export interface RevealedCredential {
  zoneName: string;
  credential: ZoneAclCredential;
}

export function CredentialDialog({ revealed, onClose }: { revealed: RevealedCredential | null; onClose: () => void }) {
  return (
    <Dialog open={revealed !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Spoke credential: {revealed?.zoneName}</DialogTitle>
          <DialogDescription>
            Fetching this credential is recorded in the audit log. Click a value to copy it.
          </DialogDescription>
        </DialogHeader>
        {revealed ? (
          <div className="space-y-3 text-sm">
            <div className="space-y-1">
              <div className="text-muted-foreground">User</div>
              <ClickToCopyString value={revealed.credential.userName} />
            </div>
            <div className="space-y-1">
              <div className="text-muted-foreground">Password</div>
              <ClickToCopyString value={revealed.credential.password} />
            </div>
            <div className="space-y-1">
              <div className="text-muted-foreground">Encryption key</div>
              <ClickToCopyString value={revealed.credential.encryptionKey} />
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
