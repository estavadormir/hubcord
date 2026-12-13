import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { start } from '../../src/server';
import {
  chatInput,
  createKeys,
  githubSignature,
  issue,
  milestone,
  modalSubmit,
  pullRequest,
  release,
  repository,
  signedHeaders,
  subcommand,
  type TestKeys,
} from '../helpers';

type Recorded = { method: string; path: string; body: unknown; authorization: string | null };

const fakeServer = (route: (request: Request, url: URL) => Response) => {
  const requests: Recorded[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const url = new URL(request.url);
      const text = await request.text();
      requests.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        body: text ? JSON.parse(text) : undefined,
        authorization: request.headers.get('authorization'),
      });
      return route(request, url);
    },
  });
  return { server, requests, url: `http://localhost:${server.port}` };
};

const waitFor = async <T>(read: () => T | undefined, timeout = 3000): Promise<T> => {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = read();
    if (value !== undefined) return value;
    await Bun.sleep(10);
  }
  throw new Error('Timed out waiting');
};

const github = fakeServer((request, url) => {
  if (url.pathname.endsWith('/labels')) return Response.json([{ name: 'bug' }]);
  if (request.method === 'POST' && url.pathname.endsWith('/issues')) {
    return Response.json(issue(77), { status: 201 });
  }
  if (url.pathname.endsWith('/issues')) return Response.json([issue(1), issue(2)]);
  if (url.pathname.endsWith('/milestones')) {
    return Response.json([milestone(1, { due_on: '2027-01-01T00:00:00Z' })]);
  }
  if (url.pathname.endsWith('/releases')) return Response.json([release('v1.0.0')]);
  if (url.pathname.endsWith('/graphql')) {
    return Response.json({
      data: {
        repository: {
          pullRequest: {
            closingIssuesReferences: { nodes: [{ number: 3 }] },
            commits: { nodes: [{ commit: { message: 'fix: crash\n\nCloses #4' } }] },
          },
        },
      },
    });
  }
  if (/\/issues\/\d+$/.test(url.pathname)) {
    return Response.json(issue(Number(url.pathname.split('/').pop())));
  }
  return Response.json({ message: 'Not Found' }, { status: 404 });
});

const discord = fakeServer(() => new Response(null, { status: 204 }));

describe('hubcord end to end', () => {
  let keys: TestKeys;
  let app: Awaited<ReturnType<typeof start>>;
  let base: string;

  beforeAll(async () => {
    keys = await createKeys();
    app = await start({
      PORT: '0',
      DISCORD_APPLICATION_ID: 'app-1',
      DISCORD_PUBLIC_KEY: keys.publicKey,
      DISCORD_GUILD_ID: 'guild-1',
      DISCORD_BOT_TOKEN: 'bot-token',
      DISCORD_API_URL: discord.url,
      GITHUB_TOKEN: 'github-token',
      GITHUB_REPOSITORY: 'acme/widgets',
      GITHUB_API_URL: github.url,
      GITHUB_LABELS: 'from-discord',
      GITHUB_MILESTONE: 'current',
      GITHUB_WEBHOOK_SECRET: 'webhook-secret',
      DISCORD_LABEL_CHANNELS: 'bug:100',
      DISCORD_RELEASE_CHANNEL: '300',
      DISCORD_MERGE_CHANNEL: '300',
    });
    base = `http://localhost:${app.server?.port}`;
  });

  afterAll(async () => {
    await app.stop();
    github.server.stop(true);
    discord.server.stop(true);
  });

  const send = async (payload: unknown) => {
    const body = JSON.stringify(payload);
    return fetch(`${base}/interactions`, {
      method: 'POST',
      body,
      headers: await signedHeaders(keys, body),
    });
  };

  const nextEdit = (after: number) =>
    waitFor(() => discord.requests.slice(after).find((request) => request.method === 'PATCH'));

  test('registers the slash commands when it starts', () => {
    const registration = discord.requests.find((request) => request.method === 'PUT');
    expect(registration?.path).toBe('/applications/app-1/guilds/guild-1/commands');
    const commands = (registration?.body ?? []) as { name: string }[];
    expect(commands.map((command) => command.name)).toEqual([
      'issue',
      'milestones',
      'releases',
      'Create issue',
    ]);
  });

  test('serves the health check and the API docs', async () => {
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ status: 'ok' });
    expect((await fetch(`${base}/openapi`)).status).toBe(200);
  });

  test('rejects forged requests', async () => {
    const response = await fetch(`${base}/interactions`, {
      method: 'POST',
      body: '{"type":1}',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(401);
  });

  test('answers the Discord ping', async () => {
    expect(await (await send({ type: 1 })).json()).toEqual({ type: 1 });
  });

  test('opens a GitHub issue from the form', async () => {
    const before = discord.requests.length;
    const response = await send(modalSubmit('issue:bug', 'Crash on launch', 'Steps to reproduce'));
    expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });

    const edit = await nextEdit(before);
    expect(edit.path).toBe('/webhooks/app-1/interaction-token/messages/@original');
    expect(edit.body).toMatchObject({
      content: 'Opened [#77 Issue 77](https://github.com/acme/widgets/issues/77)',
      allowed_mentions: { parse: [] },
    });
    expect(github.requests.find((request) => request.method === 'POST')?.body).toEqual({
      title: 'Crash on launch',
      body: 'Steps to reproduce\n\n---\nReported on Discord by tester',
      labels: ['from-discord', 'bug'],
      assignees: [],
      milestone: 1,
    });
  });

  test('lists open issues', async () => {
    const before = discord.requests.length;
    await send(chatInput('issue', [subcommand('list')]));
    const edit = await nextEdit(before);
    expect(edit.body).toMatchObject({ embeds: [{ title: 'Open issues' }] });
  });

  test('shows milestones and releases', async () => {
    const before = discord.requests.length;
    await send(chatInput('milestones'));
    expect((await nextEdit(before)).body).toMatchObject({ embeds: [{ title: 'Open milestones' }] });

    const next = discord.requests.length;
    await send(chatInput('releases'));
    expect((await nextEdit(next)).body).toMatchObject({ embeds: [{ title: 'Releases' }] });
  });

  const deliver = async (event: string, payload: unknown, secret = 'webhook-secret') => {
    const body = JSON.stringify(payload);
    return fetch(`${base}/github`, {
      method: 'POST',
      body,
      headers: {
        'content-type': 'application/json',
        'x-github-event': event,
        'x-hub-signature-256': await githubSignature(secret, body),
      },
    });
  };

  const nextPost = (after: number) =>
    waitFor(() =>
      discord.requests
        .slice(after)
        .find((request) => request.method === 'POST' && request.path.startsWith('/channels/'))
    );

  test('rejects webhook deliveries signed with another secret', async () => {
    const response = await deliver('ping', { zen: 'hi' }, 'wrong');
    expect(response.status).toBe(401);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  test('refuses bodies over 2 MB before checking them', async () => {
    const response = await fetch(`${base}/github`, {
      method: 'POST',
      body: 'x'.repeat(3 * 1024 * 1024),
      headers: { 'x-github-event': 'issues', 'x-hub-signature-256': 'sha256=00' },
    });
    expect(response.status).toBe(413);
  });

  test('posts a new bug in the bug channel', async () => {
    const before = discord.requests.length;
    const response = await deliver('issues', {
      action: 'opened',
      issue: issue(12, { body: 'It crashes\n\n---\nReported on Discord by Ana' }),
      repository,
    });
    expect(await response.json()).toEqual({ status: 'accepted' });
    const post = await nextPost(before);
    expect(post.path).toBe('/channels/100/messages');
    expect(post.authorization).toBe('Bot bot-token');
    expect(post.body).toMatchObject({
      allowed_mentions: { parse: [] },
      embeds: [{ title: '#12 Issue 12', description: 'It crashes' }],
    });
    const embed = (post.body as { embeds: { fields: { name: string; value: string }[] }[] })
      .embeds[0];
    expect(embed?.fields[0]).toMatchObject({ name: 'Reported by', value: 'Ana on Discord' });
  });

  test('posts a merge into main with the issues it closes', async () => {
    const before = discord.requests.length;
    await deliver('pull_request', { action: 'closed', pull_request: pullRequest(20), repository });
    const post = await nextPost(before);
    expect(post.path).toBe('/channels/300/messages');
    const fields = (post.body as { embeds: { fields: { name: string; value: string }[] }[] })
      .embeds[0]?.fields;
    expect(fields?.find((field) => field.name === 'Closes (2)')?.value).toContain('[#3]');
    expect(fields?.find((field) => field.name === 'Closes (2)')?.value).toContain('[#4]');
  });

  test('posts a published release', async () => {
    const before = discord.requests.length;
    await deliver('release', { action: 'published', release: release('v2.0.0'), repository });
    const post = await nextPost(before);
    expect(post.path).toBe('/channels/300/messages');
    expect(post.body).toMatchObject({ embeds: [{ title: 'v2.0.0' }] });
  });
});
