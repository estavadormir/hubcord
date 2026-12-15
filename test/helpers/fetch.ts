import type { Fetch } from '../../src/http';

export type Call = {
  url: string;
  method: string;
  headers: Headers;
  body?: unknown;
  form?: FormData;
};

export const json = (data: unknown, status = 200) => Response.json(data, { status });

export const fakeFetch = (route: (call: Call) => Response | undefined) => {
  const calls: Call[] = [];
  const fetcher: Fetch = async (url, init = {}) => {
    const call: Call = {
      url,
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      form: init.body instanceof FormData ? init.body : undefined,
    };
    calls.push(call);
    return route(call) ?? json({ message: 'Not Found' }, 404);
  };
  return { fetcher, calls };
};
