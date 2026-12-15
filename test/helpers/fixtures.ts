import type { APIInteraction } from 'discord-api-types/v10';
import { type Env, loadConfig } from '../../src/config';
import type { Issue, Milestone, PullRequest, Release } from '../../src/github';

export const testEnv: Env = {
  DISCORD_APPLICATION_ID: 'app-1',
  DISCORD_PUBLIC_KEY: '00'.repeat(32),
  DISCORD_GUILD_ID: 'guild-1',
  GITHUB_TOKEN: 'test-token',
  GITHUB_REPOSITORY: 'acme/widgets',
};

export const testConfig = (env: Env = {}) => loadConfig({ ...testEnv, ...env });

export const issue = (number: number, overrides: Partial<Issue> = {}): Issue => ({
  number,
  title: `Issue ${number}`,
  html_url: `https://github.com/acme/widgets/issues/${number}`,
  state: 'open',
  body: `Body of issue ${number}`,
  node_id: `I_${number}`,
  comments: 0,
  created_at: '2026-12-01T10:00:00Z',
  user: { login: 'octocat' },
  author_association: 'OWNER',
  labels: [{ name: 'bug' }],
  assignees: [{ login: 'octocat' }],
  milestone: milestone(1, { title: 'v1' }),
  ...overrides,
});

export const milestone = (number: number, overrides: Partial<Milestone> = {}): Milestone => ({
  number,
  title: `v${number}`,
  html_url: `https://github.com/acme/widgets/milestone/${number}`,
  state: 'open',
  open_issues: 1,
  closed_issues: 3,
  due_on: null,
  ...overrides,
});

export const release = (tag: string, overrides: Partial<Release> = {}): Release => ({
  name: tag,
  tag_name: tag,
  html_url: `https://github.com/acme/widgets/releases/tag/${tag}`,
  body: `Notes for ${tag}`,
  author: { login: 'octocat' },
  published_at: '2026-12-01T10:00:00Z',
  prerelease: false,
  draft: false,
  ...overrides,
});

export const pullRequest = (number: number, overrides: Partial<PullRequest> = {}): PullRequest => ({
  number,
  title: `Pull request ${number}`,
  html_url: `https://github.com/acme/widgets/pull/${number}`,
  body: 'Fixes #3',
  merged: true,
  merged_by: { login: 'octocat' },
  user: { login: 'hubot' },
  base: { ref: 'main' },
  milestone: null,
  ...overrides,
});

export const repository = { full_name: 'acme/widgets', default_branch: 'main' };

type Option = {
  name: string;
  type: number;
  value?: string | number | boolean;
  focused?: boolean;
  options?: Option[];
};

const base = {
  id: 'interaction-1',
  application_id: 'app-1',
  token: 'interaction-token',
  version: 1,
  guild_id: 'guild-1',
  channel_id: 'channel-1',
  channel: { id: 'channel-1', type: 0 },
  member: { roles: ['role-write'], user: { id: 'user-1', username: 'tester' } },
};

export const interaction = (value: Record<string, unknown>) =>
  ({ ...base, ...value }) as unknown as APIInteraction;

export const chatInput = (name: string, options: Option[] = [], extra = {}) =>
  interaction({ type: 2, data: { id: 'cmd-1', name, type: 1, options }, ...extra });

export const subcommand = (name: string, options: Option[] = []): Option => ({
  name,
  type: 1,
  options,
});

export const autocomplete = (name: string, options: Option[], extra = {}) =>
  interaction({ type: 4, data: { id: 'cmd-1', name, type: 1, options }, ...extra });

export const messageCommand = (content: string, extra = {}) =>
  interaction({
    type: 2,
    data: {
      id: 'cmd-2',
      name: 'Create issue',
      type: 3,
      target_id: 'message-1',
      resolved: { messages: { 'message-1': { id: 'message-1', content } } },
    },
    ...extra,
  });

export const picked = (customId: string, values: string[], type = 3) => ({
  type: 18,
  id: 9,
  component: { type, id: 10, custom_id: customId, values },
});

export const attachment = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  filename: `${id}.png`,
  content_type: 'image/png',
  size: 1000,
  url: `https://cdn.discordapp.com/ephemeral-attachments/1/${id}/${id}.png?ex=1`,
  proxy_url: `https://media.discordapp.net/ephemeral-attachments/1/${id}/${id}.png`,
  ...overrides,
});

export const modalSubmit = (
  customId: string,
  title: string,
  body: string,
  extra = {},
  fields: unknown[] = [],
  resolved?: unknown
) =>
  interaction({
    type: 5,
    data: {
      custom_id: customId,
      components: [
        { type: 18, id: 1, component: { type: 4, id: 2, custom_id: 'title', value: title } },
        { type: 18, id: 3, component: { type: 4, id: 4, custom_id: 'body', value: body } },
        ...fields,
      ],
      ...(resolved ? { resolved } : {}),
    },
    ...extra,
  });
