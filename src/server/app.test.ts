import { beforeAll, describe, expect, test } from 'bun:test';
import { createKeys, signedHeaders, type TestKeys, testConfig } from '../../test/helpers';
import { createVerifier } from '../discord';
import { createGitHub } from '../github';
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
        discord: { editReply: async () => {}, registerCommands: async () => {} },
        later: () => {},
      },
      await createVerifier(keys.publicKey)
    );
  });

  const post = async (body: string, headers: Record<string, string>) =>
    app.handle(new Request('http://localhost/interactions', { method: 'POST', body, headers }));

  test('answers the health check', async () => {
    const response = await app.handle(new Request('http://localhost/health'));
    expect(await response.json()).toEqual({ status: 'ok' });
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
});
