import { MutationCache, type DefaultError } from '@tanstack/react-query';
import { toast } from 'sonner';

// The one mutationMeta contract for every host app and for domain-ui, so a meta typo fails typecheck.
declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /** Skips both global toasts; the caller reports the outcome itself. */
      silent?: boolean;
      successMessage?: string;
      /** Replaces the extracted message in the global error toast. */
      errorMessage?: string;
    };
  }
}

export interface ToastingMutationCacheOptions {
  /** The error toast text when meta.errorMessage is unset. */
  errorMessage: (error: DefaultError) => string;
  /** Runs for every mutation error, silent ones too, before any toast. */
  onError?: (error: DefaultError) => void;
}

export function createToastingMutationCache({ errorMessage, onError }: ToastingMutationCacheOptions): MutationCache {
  return new MutationCache({
    onSuccess: (_data, _variables, _context, mutation) => {
      if (mutation.meta?.silent) return;
      if (mutation.meta?.successMessage) toast.success(mutation.meta.successMessage);
    },
    onError: (error, _variables, _context, mutation) => {
      onError?.(error);
      if (mutation.meta?.silent) return;
      toast.error(mutation.meta?.errorMessage ?? errorMessage(error));
    },
  });
}
