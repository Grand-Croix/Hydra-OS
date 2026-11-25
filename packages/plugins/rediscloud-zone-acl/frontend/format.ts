export function databaseBadgeVariant(status: string): 'success' | 'warning' | 'outline' {
  if (status === 'active') return 'success';
  if (status.startsWith('active')) return 'warning';
  return 'outline';
}
