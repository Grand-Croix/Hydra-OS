import { Card, CardContent } from '@repo/ui/components/card';

export function AccessDeniedCard({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-muted-foreground text-sm">{message}</p>
      </CardContent>
    </Card>
  );
}
