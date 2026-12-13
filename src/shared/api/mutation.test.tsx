// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useSubmitMutation } from './mutation';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useSubmitMutation', () => {
  it('sends one request for a double tap and allows the next submit after it settles', async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const fn = () => {
      calls += 1;
      return new Promise<string>((resolve) => {
        release = () => resolve('ok');
      });
    };
    const { result } = renderHook(() => useSubmitMutation({ mutationFn: fn }), { wrapper });
    act(() => {
      result.current.mutate();
      result.current.mutate();
    });
    await waitFor(() => expect(calls).toBe(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBe(1);
    await act(async () => release());
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    act(() => result.current.mutate());
    await waitFor(() => expect(calls).toBe(2));
  });

  it('gives a second mutateAsync the first call’s promise', async () => {
    let calls = 0;
    const { result } = renderHook(
      () => useSubmitMutation({ mutationFn: async () => ++calls }),
      { wrapper },
    );
    let a: Promise<number> = Promise.resolve(0);
    let b: Promise<number> = Promise.resolve(0);
    act(() => {
      a = result.current.mutateAsync();
      b = result.current.mutateAsync();
    });
    expect(a).toBe(b);
    await act(async () => expect(await a).toBe(1));
    expect(calls).toBe(1);
  });
});
