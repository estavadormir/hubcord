import { describe, expect, test } from 'bun:test';
import { testEnv } from '../../test/helpers';
import { loadConfig } from './config';

describe('loadConfig', () => {
  test('reads the required settings and fills in defaults', () => {
    const config = loadConfig(testEnv);
    expect(config.port).toBe(3000);
    expect(config.discord).toEqual({
      applicationId: 'app-1',
      publicKey: '00'.repeat(32),
      guildId: 'guild-1',
      botToken: undefined,
      writeRoleIds: [],
      publicReplies: false,
      apiUrl: 'https://discord.com/api/v10',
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
});
