export type Env = Record<string, string | undefined>;

export type LabelChannel = {
  label: string;
  channelId: string;
};

export type IssueAuthors = 'collaborators' | 'anyone';

export type DiscordConfig = {
  applicationId: string;
  publicKey: string;
  guildId: string;
  botToken?: string;
  writeRoleIds: string[];
  publicReplies: boolean;
  apiUrl: string;
  labelChannels: LabelChannel[];
  releaseChannelId?: string;
  mergeChannelId?: string;
  imageChannelId?: string;
  postIssuesFrom: IssueAuthors;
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
  webhookSecret?: string;
};

export type Config = {
  port: number;
  publicUrl?: string;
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

const channelId = (env: Env, key: string) => {
  const value = read(env, key);
  if (value && !/^\d+$/.test(value)) throw new Error(`Invalid ${key}: ${value}`);
  return value;
};

const labelChannels = (env: Env): LabelChannel[] =>
  list(read(env, 'DISCORD_LABEL_CHANNELS')).map((entry) => {
    const match = entry.match(/^(.+):(\d+)$/);
    if (!match?.[1] || !match[2]) throw new Error(`Invalid DISCORD_LABEL_CHANNELS entry: ${entry}`);
    return { label: match[1].trim(), channelId: match[2] };
  });

const issueAuthors = (env: Env): IssueAuthors => {
  const value = read(env, 'POST_ISSUES_FROM') ?? 'collaborators';
  if (value !== 'collaborators' && value !== 'anyone') {
    throw new Error(`Invalid POST_ISSUES_FROM: ${value}`);
  }
  return value;
};

const publicUrl = (env: Env) => {
  const value = read(env, 'PUBLIC_URL');
  if (value && !/^https?:\/\/[^\s/]+\/?$/.test(value)) {
    throw new Error(`Invalid PUBLIC_URL: ${value}`);
  }
  const domain = read(env, 'RAILWAY_PUBLIC_DOMAIN');
  return value?.replace(/\/$/, '') ?? (domain ? `https://${domain}` : undefined);
};

const postsToChannels = (config: Config) =>
  Boolean(
    config.discord.labelChannels.length ||
      config.discord.releaseChannelId ||
      config.discord.mergeChannelId
  );

const checkChannels = (config: Config) => {
  if (postsToChannels(config) && !config.discord.botToken) {
    throw new Error('DISCORD_BOT_TOKEN is needed to post in channels');
  }
  if (postsToChannels(config) && !config.github.webhookSecret) {
    throw new Error('GITHUB_WEBHOOK_SECRET is needed to post in channels');
  }
  return config;
};

const checkImages = (config: Config) => {
  if (!config.discord.imageChannelId) return config;
  if (!config.discord.botToken) throw new Error('DISCORD_BOT_TOKEN is needed to save images');
  if (!config.publicUrl) throw new Error('PUBLIC_URL is needed to link images');
  return config;
};

const buildConfig = (env: Env): Config => ({
  port: Number(read(env, 'PORT') ?? 3000),
  publicUrl: publicUrl(env),
  discord: {
    applicationId: required(env, 'DISCORD_APPLICATION_ID'),
    publicKey: required(env, 'DISCORD_PUBLIC_KEY'),
    guildId: required(env, 'DISCORD_GUILD_ID'),
    botToken: read(env, 'DISCORD_BOT_TOKEN'),
    writeRoleIds: list(read(env, 'DISCORD_WRITE_ROLE_IDS')),
    publicReplies: read(env, 'PUBLIC_REPLIES') === 'true',
    apiUrl: read(env, 'DISCORD_API_URL') ?? 'https://discord.com/api/v10',
    labelChannels: labelChannels(env),
    releaseChannelId: channelId(env, 'DISCORD_RELEASE_CHANNEL'),
    mergeChannelId: channelId(env, 'DISCORD_MERGE_CHANNEL'),
    imageChannelId: channelId(env, 'DISCORD_IMAGE_CHANNEL'),
    postIssuesFrom: issueAuthors(env),
  },
  github: {
    token: required(env, 'GITHUB_TOKEN'),
    ...repository(env),
    apiUrl: read(env, 'GITHUB_API_URL') ?? 'https://api.github.com',
    assignees: list(read(env, 'GITHUB_ASSIGNEES')),
    labels: list(read(env, 'GITHUB_LABELS')),
    milestone: milestone(env),
    project: project(env),
    webhookSecret: read(env, 'GITHUB_WEBHOOK_SECRET'),
  },
});

export const loadConfig = (env: Env = process.env): Config =>
  checkImages(checkChannels(buildConfig(env)));
