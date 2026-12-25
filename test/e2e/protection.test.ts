import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  attachment,
  chatInput,
  issue,
  modalSubmit,
  picked,
  repository,
  signedHeaders,
  subcommand,
} from '../helpers';
import { type Bot, botStartLimit, fakeServer, startBot, waitFor } from './helpers';

const github = fakeServer(({ method }, url) => {
  if (url.pathname.endsWith('/issues/404')) {
    return Response.json({ message: 'Not Found' }, { status: 404 });
  }
  if (url.pathname.endsWith('/issues/500')) {
    return Response.json({ message: 'internal detail' }, { status: 500 });
  }
  if (method === 'POST') return Response.json(issue(77), { status: 201 });
  return Response.json([]);
});

const discord = fakeServer(() => new Response(null, { status: 204 }));

const stranger = { user: { login: 'mallory' }, author_association: 'NONE' };

describe('hubcord protections end to end', () => {
  let bot: Bot;

  beforeAll(async () => {
    bot = await startBot({
      DISCORD_APPLICATION_ID: 'app-1',
      DISCORD_GUILD_ID: 'guild-1',
      DISCORD_BOT_TOKEN: 'bot-token',
      DISCORD_API_URL: discord.url,
      DISCORD_WRITE_ROLE_IDS: 'role-write',
      DISCORD_ISSUE_CHANNEL: '100',
      DISCORD_IMAGE_CHANNEL: '900',
      GITHUB_TOKEN: 'github-token',
      GITHUB_REPOSITORY: 'acme/widgets',
      GITHUB_API_URL: github.url,
      GITHUB_WEBHOOK_SECRET: 'webhook-secret',
      PUBLIC_URL: 'https://hubcord.test',
    });
  }, botStartLimit);

  afterAll(async () => {
    await bot?.stop();
    github.server.stop(true);
    discord.server.stop(true);
  });

  const answer = async (payload: unknown) => {
    const response = await bot.interact(payload);
    return ((await response.json()) as { data: { content: string } }).data.content;
  };

  const status = async (event: string, payload: unknown, id?: string) => {
    const response = await bot.deliver(event, payload, { id });
    return ((await response.json()) as { status: string }).status;
  };

  const editAfter = async (payload: unknown) => {
    const before = discord.requests.length;
    await bot.interact(payload);
    const edit = await waitFor(() =>
      discord.requests.slice(before).find((request) => request.path.startsWith('/webhooks/'))
    );
    return (edit.body as { content: string }).content;
  };

  const posts = () => discord.requests.filter(({ path }) => path === '/channels/100/messages');

  const view = (number: number) =>
    chatInput('issue', [subcommand('view', [{ name: 'number', type: 4, value: number }])]);

  test('refuses requests that are old or changed after signing', async () => {
    const tenMinutesAgo = String(Math.floor(Date.now() / 1000) - 600);
    expect((await bot.interact({ type: 1 }, tenMinutesAgo)).status).toBe(401);

    const changed = await fetch(`${bot.url}/interactions`, {
      method: 'POST',
      body: '{"type":2}',
      headers: await signedHeaders(bot.keys, '{"type":1}'),
    });
    expect(changed.status).toBe(401);
  });

  test('answers only its own server', async () => {
    const before = github.requests.length;
    expect(await answer(chatInput('milestones', [], { guild_id: 'guild-2' }))).toBe(
      'hubcord only works in the server it was set up for.'
    );
    expect(github.requests).toHaveLength(before);
  });

  test('lets only the chosen roles open issues', async () => {
    const before = github.requests.length;
    const outsider = { member: { roles: ['role-other'], user: { id: 'user-2', username: 'eve' } } };
    const refusal = 'You do not have a role that can open issues.';
    expect(await answer(chatInput('issue', [subcommand('new')], outsider))).toBe(refusal);
    expect(await answer(modalSubmit('issue:::', 'Sneaky', 'Body', outsider))).toBe(refusal);
    expect(github.requests).toHaveLength(before);
  });

  test('handles a repeated delivery once and never pings anyone', async () => {
    const event = {
      action: 'opened',
      issue: issue(21, { title: '@everyone look', body: 'Hi <@123> and <@&456>' }),
      repository,
    };
    expect(await status('issues', event, 'delivery-1')).toBe('accepted');
    expect(await status('issues', event, 'delivery-1')).toBe('duplicate');
    const post = await waitFor(() => posts()[0]);
    expect(post.body).toMatchObject({ allowed_mentions: { parse: [] } });
    expect(posts()).toHaveLength(1);
  });

  test('ignores other repositories and strangers', async () => {
    const before = posts().length;
    const elsewhere = { ...repository, full_name: 'mallory/widgets' };
    const comment = { html_url: 'https://github.com/x', body: 'Click here', ...stranger };
    expect(
      await status('issues', { action: 'opened', issue: issue(22), repository: elsewhere })
    ).toBe('ignored');
    expect(
      await status('issues', { action: 'opened', issue: issue(23, stranger), repository })
    ).toBe('ignored');
    expect(
      await status('issue_comment', { action: 'created', issue: issue(24), comment, repository })
    ).toBe('ignored');
    expect(posts()).toHaveLength(before);
  });

  test('downloads files from Discord only', async () => {
    const url = `${github.url}/steal.png`;
    const reply = await editAfter(
      modalSubmit('issue:::', 'Broken button', 'Tap it', {}, [picked('files', ['u-1'], 19)], {
        attachments: { 'u-1': attachment('u-1', { url }) },
      })
    );
    expect(reply).toContain('Opened [#77 Issue 77]');
    expect(reply).toContain('The files could not be saved.');
    expect(github.requests.some(({ path }) => path === '/steal.png')).toBe(false);
  });

  test('keeps GitHub errors to itself', async () => {
    expect(await editAfter(view(500))).toBe('Something went wrong while talking to GitHub.');
    expect(await editAfter(view(404))).toBe('Not found on GitHub.');
  });

  test('sends each token only to its own service', () => {
    expect(new Set(github.requests.map(({ authorization }) => authorization))).toEqual(
      new Set(['Bearer github-token'])
    );
    expect(new Set(discord.requests.map(({ authorization }) => authorization))).toEqual(
      new Set(['Bot bot-token', null])
    );
    const sent = JSON.stringify([github.requests, discord.requests].flat().map(({ body }) => body));
    expect(sent).not.toMatch(/github-token|bot-token|webhook-secret/);
  });
});
