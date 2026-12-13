// eslint-disable-next-line no-restricted-imports -- the one place allowed to use useMutation
import { useMutation, type DefaultError, type MutateOptions, type UseMutationOptions, type UseMutationResult } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

/**
 * useMutation that can't submit twice. A second mutate() while one is in flight is dropped and a
 * second mutateAsync() gets the first call's promise, so a double tap on Save / Dispatch / Approve
 * sends exactly one request. Disabling the button on isPending is not enough: the second tap lands
 * before React re-renders (audit 12 Dec: two transfers, two sales, two shred logs).
 * Every mutation in the app goes through this (ESLint no-restricted-imports).
 */
export function useSubmitMutation<TData = unknown, TError = DefaultError, TVariables = void, TContext = unknown>(
  options: UseMutationOptions<TData, TError, TVariables, TContext>,
): UseMutationResult<TData, TError, TVariables, TContext> {
  const m = useMutation(options);
  const inFlight = useRef<Promise<TData> | null>(null);
  const { mutateAsync } = m;

  const run = useCallback(
    (variables: TVariables, opts?: MutateOptions<TData, TError, TVariables, TContext>): Promise<TData> => {
      if (inFlight.current) return inFlight.current;
      const p = mutateAsync(variables, opts).finally(() => {
        inFlight.current = null;
      });
      inFlight.current = p;
      return p;
    },
    [mutateAsync],
  );
  const mutate = useCallback(
    (variables: TVariables, opts?: MutateOptions<TData, TError, TVariables, TContext>) => {
      if (inFlight.current) return;
      // Errors surface through the mutation state / per-call onError, as with useMutation().mutate.
      run(variables, opts).catch(() => undefined);
    },
    [run],
  );
  return { ...m, mutate, mutateAsync: run } as UseMutationResult<TData, TError, TVariables, TContext>;
}
