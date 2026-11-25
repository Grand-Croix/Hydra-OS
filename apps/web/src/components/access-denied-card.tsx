import { Card, CardContent } from '@repo/ui/components/card';

export function AccessDeniedCard({ message = "You don't have permission to open this page." }: { message?: string }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-muted-foreground text-sm">{message}</p>
      </CardContent>
    </Card>
  );
}
