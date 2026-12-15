import { describe, expect, test } from 'bun:test';
import { testEnv } from '../../test/helpers';
import { loadConfig } from './config';

describe('loadConfig', () => {
  test('reads the required settings and fills in defaults', () => {
    const config = loadConfig(testEnv);
    expect(config.port).toBe(3000);
    expect(config.publicUrl).toBeUndefined();
    expect(config.discord).toEqual({
      applicationId: 'app-1',
      publicKey: '00'.repeat(32),
      guildId: 'guild-1',
      botToken: undefined,
      writeRoleIds: [],
      publicReplies: false,
      apiUrl: 'https://discord.com/api/v10',
      labelChannels: [],
      releaseChannelId: undefined,
      mergeChannelId: undefined,
      imageChannelId: undefined,
      postIssuesFrom: 'collaborators',
    });
    expect(config.github).toEqual({
      token: 'test-token',
      owner: 'acme',
      repo: 'widgets',
      apiUrl: 'https://api.github.com',
      assignees: [],
      labels: [],
      milestone: undefined,
      project: undefined,
      webhookSecret: undefined,
    });
  });

  test('reads the optional settings', () => {
    const config = loadConfig({
      ...testEnv,
      PORT: '8080',
      DISCORD_BOT_TOKEN: 'bot',
      DISCORD_WRITE_ROLE_IDS: 'a, b,,',
      PUBLIC_REPLIES: 'true',
      GITHUB_ASSIGNEES: 'octocat',
      GITHUB_LABELS: 'from-discord, triage',
      GITHUB_MILESTONE: 'current',
      GITHUB_PROJECT: 'acme/6',
    });
    expect(config.port).toBe(8080);
    expect(config.discord.botToken).toBe('bot');
    expect(config.discord.writeRoleIds).toEqual(['a', 'b']);
    expect(config.discord.publicReplies).toBe(true);
    expect(config.github.assignees).toEqual(['octocat']);
    expect(config.github.labels).toEqual(['from-discord', 'triage']);
    expect(config.github.milestone).toBe('current');
    expect(config.github.project).toEqual({ owner: 'acme', number: 6 });
  });

  test('accepts a milestone number', () => {
    expect(loadConfig({ ...testEnv, GITHUB_MILESTONE: '4' }).github.milestone).toBe('4');
  });

  test.each([
    'DISCORD_APPLICATION_ID',
    'DISCORD_PUBLIC_KEY',
    'DISCORD_GUILD_ID',
    'GITHUB_TOKEN',
    'GITHUB_REPOSITORY',
  ])('fails without %s', (key) => {
    expect(() => loadConfig({ ...testEnv, [key]: ' ' })).toThrow(key);
  });

  test.each([
    ['GITHUB_REPOSITORY', 'widgets'],
    ['GITHUB_PROJECT', 'acme/board'],
    ['GITHUB_MILESTONE', 'next'],
  ])('rejects an invalid %s', (key, value) => {
    expect(() => loadConfig({ ...testEnv, [key]: value })).toThrow(`Invalid ${key}`);
  });

  test('reads the channel posts settings', () => {
    const config = loadConfig({
      ...testEnv,
      DISCORD_BOT_TOKEN: 'bot',
      GITHUB_WEBHOOK_SECRET: 'secret',
      DISCORD_LABEL_CHANNELS: 'bug:111, type: crash:222',
      DISCORD_RELEASE_CHANNEL: '333',
      DISCORD_MERGE_CHANNEL: '444',
    });
    expect(config.discord.labelChannels).toEqual([
      { label: 'bug', channelId: '111' },
      { label: 'type: crash', channelId: '222' },
    ]);
    expect(config.discord.releaseChannelId).toBe('333');
    expect(config.discord.mergeChannelId).toBe('444');
    expect(config.github.webhookSecret).toBe('secret');
    expect(loadConfig({ ...testEnv, POST_ISSUES_FROM: 'anyone' }).discord.postIssuesFrom).toBe(
      'anyone'
    );
  });

  test.each([
    ['DISCORD_LABEL_CHANNELS', 'bug', 'Invalid DISCORD_LABEL_CHANNELS entry: bug'],
    ['DISCORD_RELEASE_CHANNEL', 'releases', 'Invalid DISCORD_RELEASE_CHANNEL'],
    ['DISCORD_MERGE_CHANNEL', '#releases', 'Invalid DISCORD_MERGE_CHANNEL'],
    ['POST_ISSUES_FROM', 'everyone', 'Invalid POST_ISSUES_FROM'],
  ])('rejects an invalid %s', (key, value, message) => {
    expect(() =>
      loadConfig({ ...testEnv, DISCORD_BOT_TOKEN: 'b', GITHUB_WEBHOOK_SECRET: 's', [key]: value })
    ).toThrow(message);
  });

  test('reads the image settings', () => {
    const config = loadConfig({
      ...testEnv,
      DISCORD_BOT_TOKEN: 'bot',
      DISCORD_IMAGE_CHANNEL: '555',
      PUBLIC_URL: 'https://hubcord.example.com/',
    });
    expect(config.discord.imageChannelId).toBe('555');
    expect(config.publicUrl).toBe('https://hubcord.example.com');
  });

  test('falls back to the Railway domain for the public URL', () => {
    const config = loadConfig({ ...testEnv, RAILWAY_PUBLIC_DOMAIN: 'hubcord.up.railway.app' });
    expect(config.publicUrl).toBe('https://hubcord.up.railway.app');
  });

  test.each([
    ['PUBLIC_URL', 'hubcord.example.com', 'Invalid PUBLIC_URL'],
    ['PUBLIC_URL', 'https://hubcord.example.com/path', 'Invalid PUBLIC_URL'],
    ['DISCORD_IMAGE_CHANNEL', '#images', 'Invalid DISCORD_IMAGE_CHANNEL'],
  ])('rejects an invalid image setting %s', (key, value, message) => {
    expect(() => loadConfig({ ...testEnv, [key]: value })).toThrow(message);
  });

  test('images need the bot token and a public URL', () => {
    expect(() => loadConfig({ ...testEnv, DISCORD_IMAGE_CHANNEL: '5' })).toThrow(
      'DISCORD_BOT_TOKEN is needed to save images'
    );
    expect(() =>
      loadConfig({ ...testEnv, DISCORD_IMAGE_CHANNEL: '5', DISCORD_BOT_TOKEN: 'b' })
    ).toThrow('PUBLIC_URL is needed to link images');
  });

  test('channel posts need the bot token and the webhook secret', () => {
    expect(() => loadConfig({ ...testEnv, DISCORD_RELEASE_CHANNEL: '1' })).toThrow(
      'DISCORD_BOT_TOKEN is needed to post in channels'
    );
    expect(() =>
      loadConfig({ ...testEnv, DISCORD_RELEASE_CHANNEL: '1', DISCORD_BOT_TOKEN: 'b' })
    ).toThrow('GITHUB_WEBHOOK_SECRET is needed to post in channels');
  });
});
