import type { ReactElement, ReactNode } from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { Toaster } from '@/components/ui/feedback';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function errorResponse(status: number, code: string, message: string, details: Record<string, unknown> = {}): Response {
  return jsonResponse({ error: { code, message, details } }, status);
}

export function renderWithProviders(ui: ReactNode, { route = '/' }: { route?: string } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  const result = render(
    <>
      {ui as ReactElement}
      <Toaster />
    </>,
    { wrapper: Wrapper },
  );
  return { ...result, queryClient };
}

export type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

/**
 * Installs a URL-routing fetch mock. Handlers are checked in order; the first
 * one returning a Response wins. Requests are recorded for assertions.
 */
export function mockFetch(handlers: Array<[string | RegExp, FetchHandler]>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    for (const [pattern, handler] of handlers) {
      const matches = typeof pattern === 'string' ? url.split('?')[0] === pattern : pattern.test(url);
      if (!matches) continue;
      const response = await handler(url, init);
      if (response) return response;
    }
    return errorResponse(404, 'not_found', `No mock handler for ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return { fn, calls };
}

export function requestBody(call: { init: RequestInit }): unknown {
  const body = call.init.body;
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
