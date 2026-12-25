import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  attachment,
  autocomplete,
  chatInput,
  issue,
  messageCommand,
  milestone,
  modalSubmit,
  picked,
  pullRequest,
  release,
  repository,
  subcommand,
} from '../helpers';
import { type Bot, botStartLimit, fakeServer, startBot, waitFor } from './helpers';

const card = (number: number, title: string, status: string, state = 'OPEN') => ({
  status: { name: status },
  content: { number, title, state, url: `https://github.com/acme/widgets/issues/${number}` },
});

const board = {
  id: 'PVT_1',
  title: 'Widgets board',
  url: 'https://github.com/orgs/acme/projects/1',
  field: { options: [{ name: 'Ready' }, { name: 'In progress' }, { name: 'Done' }] },
  items: {
    pageInfo: { hasNextPage: false, endCursor: null },
    nodes: [
      card(5, 'Dark mode', 'In progress'),
      card(6, 'Login form', 'Ready'),
      card(4, 'Old crash', 'Done', 'CLOSED'),
    ],
  },
};

const closing = {
  closingIssuesReferences: { nodes: [{ number: 3 }] },
  commits: { nodes: [{ commit: { message: 'fix: crash\n\nCloses #4' } }] },
};

const answerQuery = (query: string) => {
  if (query.includes('closingIssuesReferences')) return { repository: { pullRequest: closing } };
  if (query.includes('addProjectV2ItemById')) {
    return { addProjectV2ItemById: { item: { id: 'PVTI_1' } } };
  }
  return { repositoryOwner: { projectV2: board } };
};

const github = fakeServer(({ method, body }, url) => {
  if (url.pathname.endsWith('/labels')) return Response.json([{ name: 'bug' }]);
  if (method === 'POST' && url.pathname.endsWith('/issues')) {
    return Response.json(issue(77), { status: 201 });
  }
  if (url.pathname.endsWith('/issues')) return Response.json([issue(1), issue(2)]);
  if (url.pathname.endsWith('/milestones')) {
    return Response.json([milestone(1, { due_on: '2027-01-01T00:00:00Z' })]);
  }
  if (url.pathname.endsWith('/releases')) return Response.json([release('v1.0.0')]);
  if (url.pathname.endsWith('/graphql')) {
    return Response.json({ data: answerQuery((body as { query: string }).query) });
  }
  if (/\/issues\/\d+$/.test(url.pathname)) {
    return Response.json(issue(Number(url.pathname.split('/').pop())));
  }
  return Response.json({ message: 'Not Found' }, { status: 404 });
});

const savedId = '1500000000000000009';
const sourceId = '1500000000000000001';

const savedFiles = (files: File[]) =>
  files.map(({ name }) => ({
    id: name,
    filename: name,
    url: `${discord.url}/cdn/saved/${name}?ex=1`,
  }));

const announcedId = '1500000000000000100';

const announced = [
  {
    id: announcedId,
    author: { id: 'app-1' },
    embeds: [{ author: { name: 'New issue' }, url: 'https://github.com/acme/widgets/issues/12' }],
  },
];

const discord = fakeServer(({ method, files }, url) => {
  if (url.pathname.startsWith('/cdn/')) return new Response('png bytes');
  if (method === 'GET' && url.pathname === '/channels/100/messages') {
    return Response.json(announced);
  }
  if (url.pathname === `/channels/channel-1/messages/${sourceId}`) {
    const url = `${discord.url}/cdn/upload/photo.png?ex=1`;
    return Response.json({
      id: sourceId,
      attachments: [attachment('a-1', { filename: 'photo.png', url })],
    });
  }
  if (method === 'POST' && url.pathname === '/channels/900/messages') {
    return Response.json({ id: savedId, attachments: savedFiles(files) });
  }
  if (url.pathname === `/channels/900/messages/${savedId}`) return Response.json({ id: savedId });
  return new Response(null, { status: 204 });
});

describe('hubcord end to end', () => {
  let bot: Bot;
  let base: string;

  beforeAll(async () => {
    bot = await startBot({
      DISCORD_APPLICATION_ID: 'app-1',
      DISCORD_GUILD_ID: 'guild-1',
      DISCORD_BOT_TOKEN: 'bot-token',
      DISCORD_API_URL: discord.url,
      GITHUB_TOKEN: 'github-token',
      GITHUB_REPOSITORY: 'acme/widgets',
      GITHUB_API_URL: github.url,
      GITHUB_LABELS: 'from-discord',
      GITHUB_MILESTONE: 'current',
      GITHUB_PROJECT: 'acme/1',
      GITHUB_WEBHOOK_SECRET: 'webhook-secret',
      DISCORD_ISSUE_CHANNEL: '100',
      DISCORD_RELEASE_CHANNEL: '300',
      DISCORD_MERGE_CHANNEL: '300',
      DISCORD_IMAGE_CHANNEL: '900',
      PUBLIC_URL: 'https://hubcord.test',
    });
    base = bot.url;
  }, botStartLimit);

  afterAll(async () => {
    await bot?.stop();
    github.server.stop(true);
    discord.server.stop(true);
  });

  const send = (payload: unknown) => bot.interact(payload);

  const createdSince = (after: number) =>
    github.requests
      .slice(after)
      .find((request) => request.method === 'POST' && request.path.endsWith('/issues'))?.body as
      | { title: string; body: string; labels: string[]; assignees: string[]; milestone?: number }
      | undefined;

  const nextEdit = (after: number) =>
    waitFor(() =>
      discord.requests
        .slice(after)
        .find((request) => request.method === 'PATCH' && request.path.startsWith('/webhooks/'))
    );

  test('registers the slash commands when it starts', async () => {
    const registration = await waitFor(() =>
      discord.requests.find((request) => request.method === 'PUT')
    );
    expect(registration.path).toBe('/applications/app-1/guilds/guild-1/commands');
    const commands = registration.body as { name: string }[];
    expect(commands.map((command) => command.name)).toEqual([
      'issue',
      'milestones',
      'releases',
      'roadmap',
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
    const githubBefore = github.requests.length;
    const response = await send(
      modalSubmit('issue:::', 'Crash on launch', 'Steps to reproduce', {}, [
        picked('type', ['bug']),
      ])
    );
    expect(await response.json()).toEqual({ type: 5, data: { flags: 64 } });

    const edit = await nextEdit(before);
    expect(edit.path).toBe('/webhooks/app-1/interaction-token/messages/@original');
    expect(edit.body).toMatchObject({
      content: 'Opened [#77 Issue 77](https://github.com/acme/widgets/issues/77)',
      allowed_mentions: { parse: [] },
    });
    expect(createdSince(githubBefore)).toEqual({
      title: 'Crash on launch',
      body: 'Steps to reproduce\n\n---\nReported on Discord by tester',
      labels: ['from-discord', 'bug'],
      assignees: [],
      milestone: 1,
    });
    expect(github.requests.at(-1)?.body).toMatchObject({
      query: expect.stringContaining('addProjectV2ItemById'),
      variables: { project: 'PVT_1', content: 'I_77' },
    });
  });

  test('suggests milestones while typing', async () => {
    const response = await send(
      autocomplete('issue', [
        subcommand('new', [{ name: 'milestone', type: 3, value: 'V', focused: true }]),
      ])
    );
    expect(await response.json()).toEqual({
      type: 8,
      data: {
        choices: [
          { name: 'No milestone', value: 'none' },
          { name: 'v1 (due 2027-01-01)', value: '1' },
        ],
      },
    });
  });

  test('opens the form with type, urgency and files', async () => {
    const response = await send(
      chatInput('issue', [
        subcommand('new', [
          { name: 'milestone', type: 3, value: '1' },
          { name: 'due', type: 3, value: '2027-01-15' },
        ]),
      ])
    );
    const modal = (await response.json()) as {
      data: { custom_id: string; components: { label: string }[] };
    };
    expect(modal.data.custom_id).toBe('issue:2027-01-15::1');
    expect(modal.data.components.map((component) => component.label)).toEqual([
      'Title',
      'Description',
      'Type',
      'Urgency',
      'Files',
    ]);
  });

  test('saves files from the form and links them through hubcord', async () => {
    const before = discord.requests.length;
    const githubBefore = github.requests.length;
    await send(
      modalSubmit(
        'issue:2027-01-15::',
        'Broken button',
        'Tap it',
        {},
        [
          picked('type', ['enhancement']),
          picked('urgency', ['urgent']),
          picked('files', ['u-1'], 19),
        ],
        {
          attachments: {
            'u-1': attachment('u-1', {
              filename: 'screen.png',
              url: `${discord.url}/cdn/upload/screen.png?ex=1`,
            }),
          },
        }
      )
    );
    const edit = await nextEdit(before);
    expect(edit.body).toMatchObject({
      content: 'Opened [#77 Issue 77](https://github.com/acme/widgets/issues/77)',
    });

    const upload = discord.requests
      .slice(before)
      .find((request) => request.method === 'POST' && request.path === '/channels/900/messages');
    expect(upload?.authorization).toBe('Bot bot-token');
    const downloads = discord.requests.filter(({ path }) => path.startsWith('/cdn/upload/'));
    expect(downloads.map(({ authorization }) => authorization)).toEqual([null]);
    const file = upload?.files[0] as File;
    expect(file.name).toMatch(/^[a-f0-9]{32}\.png$/);
    expect(await file.text()).toBe('png bytes');

    const created = createdSince(githubBefore);
    expect(created).toMatchObject({
      title: 'Broken button',
      labels: ['from-discord', 'enhancement', 'priority: urgent'],
      milestone: 1,
    });
    expect(created?.body).toContain(
      `Deadline: 2027-01-15\n\n**Files**\n![screen.png](https://hubcord.test/images/${savedId}/${file.name})`
    );

    const caption = discord.requests
      .slice(before)
      .find((request) => request.path === `/channels/900/messages/${savedId}`);
    expect(caption?.method).toBe('PATCH');
    expect(caption?.body).toMatchObject({
      content: 'Files for [#77 Issue 77](https://github.com/acme/widgets/issues/77)',
    });

    const link = await fetch(`${base}/images/${savedId}/${file.name}`, { redirect: 'manual' });
    expect(link.status).toBe(302);
    expect(link.headers.get('location')).toBe(`${discord.url}/cdn/saved/${file.name}?ex=1`);
    const unknown = await fetch(`${base}/images/${savedId}/${'0'.repeat(32)}.png`, {
      redirect: 'manual',
    });
    expect(unknown.status).toBe(404);
  });

  test('turns a message into an issue with its files', async () => {
    const content = 'Login fails\nSee the photo';
    const message = { id: sourceId, content, attachments: [attachment('a-1')] };
    const opened = await send(
      messageCommand(content, {
        data: {
          id: 'cmd-2',
          name: 'Create issue',
          type: 3,
          target_id: sourceId,
          resolved: { messages: { [sourceId]: message } },
        },
      })
    );
    const form = (await opened.json()) as { data: { custom_id: string } };
    expect(form.data.custom_id).toBe(`issue::${sourceId}:`);

    const before = discord.requests.length;
    const githubBefore = github.requests.length;
    await send(modalSubmit(form.data.custom_id, 'Login fails', content));
    await nextEdit(before);
    const created = createdSince(githubBefore);
    expect(created?.title).toBe('Login fails');
    expect(created?.body).toContain(`![photo.png](https://hubcord.test/images/${savedId}/`);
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

  test('shows the project board grouped by status', async () => {
    const before = discord.requests.length;
    await send(chatInput('roadmap'));
    expect((await nextEdit(before)).body).toMatchObject({
      embeds: [
        {
          title: 'Widgets board',
          description: '2 open items',
          fields: [
            {
              name: 'Ready (1)',
              value: '[#6](https://github.com/acme/widgets/issues/6) Login form',
            },
            {
              name: 'In progress (1)',
              value: '[#5](https://github.com/acme/widgets/issues/5) Dark mode',
            },
          ],
        },
      ],
    });
  });

  const deliver = (event: string, payload: unknown) => bot.deliver(event, payload);

  const nextPost = (after: number) =>
    waitFor(() =>
      discord.requests
        .slice(after)
        .find((request) => request.method === 'POST' && request.path.startsWith('/channels/'))
    );

  test('rejects webhook deliveries signed with another secret', async () => {
    const response = await bot.deliver('ping', { zen: 'hi' }, { secret: 'wrong' });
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

  test('posts a new issue in the issues channel', async () => {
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

  test('replies under the announcement when an issue is closed', async () => {
    const before = discord.requests.length;
    await deliver('issues', {
      action: 'closed',
      issue: issue(12, { state: 'closed', state_reason: 'not_planned' }),
      sender: { login: 'ana' },
      repository,
    });
    const post = await nextPost(before);
    expect(post.path).toBe('/channels/100/messages');
    expect(post.body).toEqual({
      content:
        '**Closed as not planned** by ana: [#12 Issue 12](https://github.com/acme/widgets/issues/12)',
      embeds: [],
      allowed_mentions: { parse: [] },
      flags: 4,
      message_reference: { message_id: announcedId, fail_if_not_exists: false },
    });
    const search = discord.requests.slice(before).find((request) => request.method === 'GET');
    expect(search?.path).toBe('/channels/100/messages?limit=100');
    expect(search?.authorization).toBe('Bot bot-token');
  });

  test('replies under the announcement when an issue is reopened', async () => {
    const before = discord.requests.length;
    await deliver('issues', {
      action: 'reopened',
      issue: issue(12),
      sender: { login: 'ana' },
      repository,
    });
    expect((await nextPost(before)).body).toMatchObject({
      content: '**Reopened** by ana: [#12 Issue 12](https://github.com/acme/widgets/issues/12)',
      message_reference: { message_id: announcedId },
    });
  });

  test('strips the announcement of a deleted issue and replies under it', async () => {
    const before = discord.requests.length;
    await deliver('issues', {
      action: 'deleted',
      issue: issue(12, { body: 'Contains a secret' }),
      sender: { login: 'ana' },
      repository,
    });
    const post = await nextPost(before);
    const edit = discord.requests
      .slice(before)
      .find((request) => request.method === 'PATCH' && request.path.startsWith('/channels/'));
    expect(edit?.path).toBe(`/channels/100/messages/${announcedId}`);
    expect(edit?.body).toMatchObject({
      embeds: [{ author: { name: 'Deleted issue' }, title: '#12 Issue 12' }],
    });
    expect(JSON.stringify(edit?.body)).not.toContain('secret');
    expect(JSON.stringify(edit?.body)).not.toContain('"url"');
    expect(post.body).toMatchObject({
      content: '**Deleted** by ana: #12 Issue 12',
      message_reference: { message_id: announcedId },
    });
  });

  test('replies under the announcement when someone comments on GitHub', async () => {
    const before = discord.requests.length;
    const response = await deliver('issue_comment', {
      action: 'created',
      issue: issue(12),
      comment: {
        html_url: 'https://github.com/acme/widgets/issues/12#issuecomment-7',
        body: 'Fixed on main, please retest',
        user: { login: 'ana', type: 'User' },
        author_association: 'OWNER',
      },
      repository,
    });
    expect(await response.json()).toEqual({ status: 'accepted' });
    const post = await nextPost(before);
    expect(post.path).toBe('/channels/100/messages');
    expect(post.body).toMatchObject({
      allowed_mentions: { parse: [] },
      message_reference: { message_id: announcedId, fail_if_not_exists: false },
      embeds: [
        {
          author: { name: 'ana commented' },
          url: 'https://github.com/acme/widgets/issues/12#issuecomment-7',
          description: 'Fixed on main, please retest',
        },
      ],
    });
  });
});
