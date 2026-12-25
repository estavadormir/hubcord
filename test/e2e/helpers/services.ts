export type Recorded = {
  method: string;
  path: string;
  body: unknown;
  files: File[];
  authorization: string | null;
};

export type Route = (call: Recorded, url: URL) => Response;

export const fakeServer = (route: Route) => {
  const requests: Recorded[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const isForm = request.headers.get('content-type')?.startsWith('multipart/form-data');
      const form = isForm ? await request.formData() : undefined;
      const files = [...(form?.values() ?? [])].filter(
        (value) => typeof value !== 'string'
      ) as unknown as File[];
      const text = form ? '' : await request.text();
      const call: Recorded = {
        method: request.method,
        path: `${url.pathname}${url.search}`,
        body: text ? JSON.parse(text) : undefined,
        files,
        authorization: request.headers.get('authorization'),
      };
      requests.push(call);
      return route(call, url);
    },
  });
  return { server, requests, url: `http://localhost:${server.port}` };
};

export const waitFor = async <T>(read: () => T | undefined, timeout = 3000): Promise<T> => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = read();
    if (value !== undefined) return value;
    await Bun.sleep(10);
  }
  throw new Error('Timed out waiting');
};
