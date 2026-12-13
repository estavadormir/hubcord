import { describe, expect, test } from 'bun:test';
import { fakeFetch, testConfig } from '../../test/helpers';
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
});
