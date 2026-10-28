import { Fingerprint } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card';
import { type MetadataCardProps, MetadataRows } from './metadata-card';

/** Metadata tab body: the open counterpart of the collapsed `MetadataCard`. */
export function MetadataFacts(props: MetadataCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Fingerprint className="h-5 w-5" />
          Metadata
        </CardTitle>
        <CardDescription>Record identifiers and timestamps.</CardDescription>
      </CardHeader>
      <CardContent>
        <MetadataRows {...props} />
      </CardContent>
    </Card>
  );
}
