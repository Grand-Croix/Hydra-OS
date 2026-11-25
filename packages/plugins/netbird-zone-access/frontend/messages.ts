import { NetbirdErrorResponseSchema, type ReconcileResult } from '../schemas';

export function responseError(response: { status: number; body: unknown }): string {
  const parsed = NetbirdErrorResponseSchema.safeParse(response.body);
  return parsed.success ? parsed.data.message : `Request failed (${response.status}).`;
}

export function thrownError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function kinds(list: readonly string[]): string {
  return list.length === 0 ? 'nothing' : list.join(', ');
}

export function describeKinds(result: ReconcileResult): string {
  return `Created: ${kinds(result.createdKinds)}. Updated: ${kinds(result.updatedKinds)}. Deleted: ${kinds(result.deletedKinds)}.`;
}
