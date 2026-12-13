export type Env = Record<string, string | undefined>;

export type DiscordConfig = {
  applicationId: string;
  publicKey: string;
  guildId: string;
  botToken?: string;
  writeRoleIds: string[];
  publicReplies: boolean;
  apiUrl: string;
};

export type ProjectConfig = {
  owner: string;
  number: number;
};

export type GitHubConfig = {
  token: string;
  owner: string;
  repo: string;
  apiUrl: string;
  assignees: string[];
  labels: string[];
  milestone?: string;
  project?: ProjectConfig;
};

export type Config = {
  port: number;
  discord: DiscordConfig;
  github: GitHubConfig;
};

const read = (env: Env, key: string) => env[key]?.trim() || undefined;

const required = (env: Env, key: string) => {
  const value = read(env, key);
  if (!value) throw new Error(`Missing environment variable ${key}`);
  return value;
};

const list = (value?: string) =>
  value
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean) ?? [];

const pair = (env: Env, key: string, pattern: RegExp) => {
  const value = read(env, key);
  if (!value) return undefined;
  const match = value.match(pattern);
  if (!match?.[1] || !match[2]) throw new Error(`Invalid ${key}: ${value}`);
  return [match[1], match[2]] as const;
};

const repository = (env: Env) => {
  const value = pair(env, 'GITHUB_REPOSITORY', /^([\w.-]+)\/([\w.-]+)$/);
  if (!value) throw new Error('Missing environment variable GITHUB_REPOSITORY');
  return { owner: value[0], repo: value[1] };
};

const project = (env: Env): ProjectConfig | undefined => {
  const value = pair(env, 'GITHUB_PROJECT', /^([\w.-]+)\/(\d+)$/);
  return value && { owner: value[0], number: Number(value[1]) };
};

const milestone = (env: Env) => {
  const value = read(env, 'GITHUB_MILESTONE');
  if (value && value !== 'current' && !/^\d+$/.test(value)) {
    throw new Error(`Invalid GITHUB_MILESTONE: ${value}`);
  }
  return value;
};

export const loadConfig = (env: Env = process.env): Config => ({
  port: Number(read(env, 'PORT') ?? 3000),
  discord: {
    applicationId: required(env, 'DISCORD_APPLICATION_ID'),
    publicKey: required(env, 'DISCORD_PUBLIC_KEY'),
    guildId: required(env, 'DISCORD_GUILD_ID'),
    botToken: read(env, 'DISCORD_BOT_TOKEN'),
    writeRoleIds: list(read(env, 'DISCORD_WRITE_ROLE_IDS')),
    publicReplies: read(env, 'PUBLIC_REPLIES') === 'true',
    apiUrl: read(env, 'DISCORD_API_URL') ?? 'https://discord.com/api/v10',
  },
  github: {
    token: required(env, 'GITHUB_TOKEN'),
    ...repository(env),
    apiUrl: read(env, 'GITHUB_API_URL') ?? 'https://api.github.com',
    assignees: list(read(env, 'GITHUB_ASSIGNEES')),
    labels: list(read(env, 'GITHUB_LABELS')),
    milestone: milestone(env),
    project: project(env),
  },
});
