import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import {
  createKeys,
  githubSignature,
  quietDiscord,
  quietImages,
  signedHeaders,
  type TestKeys,
  testConfig,
} from '../../test/helpers';
import { createVerifier } from '../discord';
import { createGitHub, createWebhookVerifier } from '../github';
import type { Found } from '../images';
import { createApp } from './app';

describe('createApp', () => {
  let keys: TestKeys;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    keys = await createKeys();
    const config = testConfig({ DISCORD_PUBLIC_KEY: keys.publicKey });
    app = createApp(
      {
        config,
        github: createGitHub(config.github),
        discord: quietDiscord(),
        images: quietImages(),
        later: () => {},
      },
      { discord: await createVerifier(keys.publicKey) }
    );
  });

  const post = async (body: string, headers: Record<string, string>) =>
    app.handle(new Request('http://localhost/interactions', { method: 'POST', body, headers }));

  test('answers the health check with security headers', async () => {
    const response = await app.handle(new Request('http://localhost/health'));
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000');
  });

  test('pins the API docs script version', async () => {
    const page = await (await app.handle(new Request('http://localhost/openapi'))).text();
    expect(page).toContain('@scalar/api-reference@1.88.0');
    expect(page).not.toContain('@latest');
  });

  test('answers a signed ping', async () => {
    const body = JSON.stringify({ type: 1 });
    const response = await post(body, await signedHeaders(keys, body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ type: 1 });
  });

  test('refuses an unsigned request', async () => {
    const response = await post('{"type":1}', { 'content-type': 'application/json' });
    expect(response.status).toBe(401);
  });

  test('refuses a request signed for another body', async () => {
    const headers = await signedHeaders(keys, '{"type":1}');
    expect((await post('{"type":2}', headers)).status).toBe(401);
  });

  test('publishes the OpenAPI document', async () => {
    const response = await app.handle(new Request('http://localhost/openapi/json'));
    const document = (await response.json()) as { paths: Record<string, unknown> };
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining(['/health', '/interactions'])
    );
  });

  test('answers 404 for GitHub webhooks when no secret is set', async () => {
    const response = await app.handle(
      new Request('http://localhost/github', { method: 'POST', body: '{}' })
    );
    expect(response.status).toBe(404);
  });
});

describe('GitHub webhooks', () => {
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    const keys = await createKeys();
    const config = testConfig({ DISCORD_PUBLIC_KEY: keys.publicKey });
    app = createApp(
      {
        config,
        github: createGitHub(config.github),
        discord: quietDiscord(),
        images: quietImages(),
        later: () => {},
      },
      {
        discord: await createVerifier(keys.publicKey),
        github: await createWebhookVerifier('secret'),
      }
    );
  });

  const send = async (event: string, body: string, signature?: string) =>
    app.handle(
      new Request('http://localhost/github', {
        method: 'POST',
        body,
        headers: {
          'content-type': 'application/json',
          'x-github-event': event,
          'x-hub-signature-256': signature ?? (await githubSignature('secret', body)),
        },
      })
    );

  test('refuses an unsigned delivery', async () => {
    expect((await send('ping', '{}', 'sha256=00')).status).toBe(401);
  });

  test('answers the GitHub ping', async () => {
    expect(await (await send('ping', '{"zen":"hi"}')).json()).toEqual({ status: 'pong' });
  });

  test('skips a delivery it has already handled', async () => {
    const body = JSON.stringify({ repository: { full_name: 'acme/widgets' } });
    const deliver = async () =>
      app.handle(
        new Request('http://localhost/github', {
          method: 'POST',
          body,
          headers: {
            'x-github-event': 'push',
            'x-github-delivery': 'delivery-1',
            'x-hub-signature-256': await githubSignature('secret', body),
          },
        })
      );
    expect(await (await deliver()).json()).toEqual({ status: 'ignored' });
    expect(await (await deliver()).json()).toEqual({ status: 'duplicate' });
  });

  test('reports ignored events', async () => {
    const response = await send(
      'push',
      JSON.stringify({ repository: { full_name: 'acme/widgets' } })
    );
    expect(await response.json()).toEqual({ status: 'ignored' });
  });
});

describe('image links', () => {
  const appWith = async (find: (message: string, file: string) => Promise<Found>) => {
    const keys = await createKeys();
    const config = testConfig({ DISCORD_PUBLIC_KEY: keys.publicKey });
    return createApp(
      {
        config,
        github: createGitHub(config.github),
        discord: quietDiscord(),
        images: quietImages({ find }),
        later: () => {},
      },
      { discord: await createVerifier(keys.publicKey) }
    );
  };

  const open = async (app: ReturnType<typeof createApp>) =>
    app.handle(new Request('http://localhost/images/1500000000000000009/abc.png'));

  test('sends the browser to a fresh Discord link', async () => {
    const asked: string[] = [];
    const app = await appWith(async (message, file) => {
      asked.push(message, file);
      return { status: 'found', url: 'https://cdn.discordapp.com/attachments/1/2/abc.png?ex=1' };
    });
    const response = await open(app);
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      'https://cdn.discordapp.com/attachments/1/2/abc.png?ex=1'
    );
    expect(response.headers.get('cache-control')).toBe('public, max-age=300');
    expect(asked).toEqual(['1500000000000000009', 'abc.png']);
  });

  test.each([
    ['missing', 404],
    ['busy', 429],
  ] as const)('answers %s images with %i', async (state, code) => {
    const app = await appWith(async () => ({ status: state }));
    expect((await open(app)).status).toBe(code);
  });

  test('answers 502 when Discord fails', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    const app = await appWith(async () => {
      throw new Error('Discord answered 500 for GET');
    });
    expect((await open(app)).status).toBe(502);
    error.mockRestore();
  });
});
