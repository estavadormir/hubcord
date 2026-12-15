import { describe, expect, test } from 'bun:test';
import { fakeFetch, json, testConfig } from '../../test/helpers';
import { createDiscordApi } from './api';
import { commandsFor } from './commands';

describe('createDiscordApi', () => {
  const config = testConfig({ DISCORD_BOT_TOKEN: 'bot-token' });

  test('edits the original reply of an interaction', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response(null, { status: 200 }));
    await createDiscordApi(config.discord, fetcher).editReply('token-1', { content: 'hi' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('PATCH');
    expect(calls[0]?.url).toBe(
      'https://discord.com/api/v10/webhooks/app-1/token-1/messages/@original'
    );
    expect(calls[0]?.body).toEqual({ content: 'hi' });
  });

  test('registers the guild commands with the bot token', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('[]', { status: 200 }));
    await createDiscordApi(config.discord, fetcher).registerCommands(commandsFor(config));
    expect(calls[0]?.method).toBe('PUT');
    expect(calls[0]?.url).toBe(
      'https://discord.com/api/v10/applications/app-1/guilds/guild-1/commands'
    );
    expect(calls[0]?.headers.get('authorization')).toBe('Bot bot-token');
  });

  test('throws when Discord refuses', async () => {
    const { fetcher } = fakeFetch(() => new Response('nope', { status: 401 }));
    expect(createDiscordApi(config.discord, fetcher).editReply('t', {})).rejects.toThrow(
      'Discord answered 401 for PATCH'
    );
  });

  test('posts a message in a channel with the bot token', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('{}', { status: 200 }));
    await createDiscordApi(config.discord, fetcher).postMessage('555', { content: 'hi' });
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toBe('https://discord.com/api/v10/channels/555/messages');
    expect(calls[0]?.headers.get('authorization')).toBe('Bot bot-token');
    expect(calls[0]?.body).toEqual({ content: 'hi' });
  });

  test('posts files as a form and returns the message', async () => {
    const posted = { id: 'm-1', attachments: [{ id: 'a-1', filename: 'x.png' }] };
    const { fetcher, calls } = fakeFetch(() => json(posted));
    const result = await createDiscordApi(config.discord, fetcher).postFiles(
      '555',
      { content: 'Images' },
      [{ name: 'x.png', data: new Blob(['png']) }]
    );
    expect(result).toEqual(posted as never);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toBe('https://discord.com/api/v10/channels/555/messages');
    expect(calls[0]?.headers.get('authorization')).toBe('Bot bot-token');
    expect(calls[0]?.headers.get('content-type')).toBeNull();
    expect(JSON.parse(String(calls[0]?.form?.get('payload_json')))).toEqual({ content: 'Images' });
    const file = calls[0]?.form?.get('files[0]') as File;
    expect(file.name).toBe('x.png');
    expect(await file.text()).toBe('png');
  });

  test('reads and edits a channel message', async () => {
    const { fetcher, calls } = fakeFetch(() => json({ id: 'm-1', attachments: [] }));
    const api = createDiscordApi(config.discord, fetcher);
    expect(await api.getMessage('555', 'm-1')).toEqual({ id: 'm-1', attachments: [] });
    await api.editMessage('555', 'm-1', { content: 'done' });
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['GET', 'https://discord.com/api/v10/channels/555/messages/m-1'],
      ['PATCH', 'https://discord.com/api/v10/channels/555/messages/m-1'],
    ]);
    expect(calls[0]?.body).toBeUndefined();
    expect(calls[1]?.body).toEqual({ content: 'done' });
  });

  test('lists a page of channel messages, newest first', async () => {
    const page = [{ id: 'm-2', author: { id: 'app-1' }, embeds: [] }];
    const { fetcher, calls } = fakeFetch(() => json(page));
    const api = createDiscordApi(config.discord, fetcher);
    expect(await api.listMessages('555')).toEqual(page);
    await api.listMessages('555', 'm-2');
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['GET', 'https://discord.com/api/v10/channels/555/messages?limit=100'],
      ['GET', 'https://discord.com/api/v10/channels/555/messages?limit=100&before=m-2'],
    ]);
    expect(calls[0]?.headers.get('authorization')).toBe('Bot bot-token');
  });

  test('keeps the status when Discord refuses', async () => {
    const { fetcher } = fakeFetch(() => json({}, 404));
    const error = await createDiscordApi(config.discord, fetcher)
      .getMessage('555', 'm-1')
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 404, message: 'Discord answered 404 for GET' });
  });

  test('downloads files only from Discord', async () => {
    const { fetcher, calls } = fakeFetch((call) =>
      call.url.includes('gone') ? new Response(null, { status: 404 }) : new Response('bytes')
    );
    const api = createDiscordApi(config.discord, fetcher);
    expect(await (await api.download('https://cdn.discordapp.com/a/1/x.png?ex=1')).text()).toBe(
      'bytes'
    );
    expect(await (await api.download('https://media.discordapp.net/a/1/x.png')).text()).toBe(
      'bytes'
    );
    await expect(api.download('https://cdn.discordapp.com/gone.png')).rejects.toThrow(
      'Discord answered 404 for a file'
    );
    await expect(api.download('https://example.com/x.png')).rejects.toThrow(
      'Not a Discord file link'
    );
    expect(calls).toHaveLength(3);
    expect(calls[0]?.headers.get('authorization')).toBeNull();
  });

  test('waits and retries once when Discord rate limits', async () => {
    let attempts = 0;
    const { fetcher, calls } = fakeFetch(() => {
      attempts += 1;
      return attempts === 1 ? json({ retry_after: 0.01 }, 429) : new Response('{}');
    });
    await createDiscordApi(config.discord, fetcher).postMessage('555', { content: 'hi' });
    expect(calls).toHaveLength(2);
  });

  test('gives up after a second rate limit', async () => {
    const { fetcher, calls } = fakeFetch(() => new Response('not json', { status: 429 }));
    const started = Date.now();
    const api = createDiscordApi({ ...config.discord }, fetcher);
    await expect(api.postMessage('555', {})).rejects.toThrow('Discord answered 429 for POST');
    expect(calls).toHaveLength(2);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
  });
});
