import type {
  APIAllowedMentions,
  APIEmbed,
  RESTPutAPIApplicationGuildCommandsJSONBody,
} from 'discord-api-types/v10';
import type { DiscordConfig } from '../config';
import { defaultFetch, type Fetch } from '../http';

export type Message = {
  content?: string;
  embeds?: APIEmbed[];
  allowed_mentions?: APIAllowedMentions;
};

export type DiscordApi = {
  editReply: (token: string, message: Message) => Promise<void>;
  postMessage: (channelId: string, message: Message) => Promise<void>;
  registerCommands: (commands: RESTPutAPIApplicationGuildCommandsJSONBody) => Promise<void>;
};

const maxRetryMs = 10_000;

const waitFor = async (response: Response) => {
  const { retry_after: seconds = 1 } = (await response.json().catch(() => ({}))) as {
    retry_after?: number;
  };
  await Bun.sleep(Math.min(seconds * 1000, maxRetryMs));
};

export const createDiscordApi = (
  config: DiscordConfig,
  fetcher: Fetch = defaultFetch
): DiscordApi => {
  const send = async (path: string, method: string, body: unknown, bot = false) => {
    const request = () =>
      fetcher(`${config.apiUrl}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(bot ? { authorization: `Bot ${config.botToken}` } : {}),
        },
        body: JSON.stringify(body),
      });
    const first = await request();
    const response = first.status === 429 ? await waitFor(first).then(request) : first;
    if (!response.ok) throw new Error(`Discord answered ${response.status} for ${method}`);
  };

  return {
    editReply: (token, message) =>
      send(`/webhooks/${config.applicationId}/${token}/messages/@original`, 'PATCH', message),
    postMessage: (channelId, message) =>
      send(`/channels/${channelId}/messages`, 'POST', message, true),
    registerCommands: (commands) =>
      send(
        `/applications/${config.applicationId}/guilds/${config.guildId}/commands`,
        'PUT',
        commands,
        true
      ),
  };
};
