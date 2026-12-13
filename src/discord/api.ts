import type {
  RESTPatchAPIInteractionOriginalResponseJSONBody,
  RESTPutAPIApplicationGuildCommandsJSONBody,
} from 'discord-api-types/v10';
import type { DiscordConfig } from '../config';
import { defaultFetch, type Fetch } from '../http';

export type ReplyMessage = RESTPatchAPIInteractionOriginalResponseJSONBody;

export type DiscordApi = {
  editReply: (token: string, message: ReplyMessage) => Promise<void>;
  registerCommands: (commands: RESTPutAPIApplicationGuildCommandsJSONBody) => Promise<void>;
};

export const createDiscordApi = (
  config: DiscordConfig,
  fetcher: Fetch = defaultFetch
): DiscordApi => {
  const send = async (path: string, init: RequestInit) => {
    const response = await fetcher(`${config.apiUrl}${path}`, init);
    if (!response.ok) throw new Error(`Discord answered ${response.status} for ${init.method}`);
  };

  return {
    editReply: (token, message) =>
      send(`/webhooks/${config.applicationId}/${token}/messages/@original`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(message),
      }),
    registerCommands: (commands) =>
      send(`/applications/${config.applicationId}/guilds/${config.guildId}/commands`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bot ${config.botToken}`,
        },
        body: JSON.stringify(commands),
      }),
  };
};
