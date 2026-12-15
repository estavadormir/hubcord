import type {
  APIAllowedMentions,
  APIAttachment,
  APIEmbed,
  RESTAPIMessageReference,
  RESTPutAPIApplicationGuildCommandsJSONBody,
} from 'discord-api-types/v10';
import type { DiscordConfig } from '../config';
import { defaultFetch, type Fetch } from '../http';

export type Message = {
  content?: string;
  embeds?: APIEmbed[];
  allowed_mentions?: APIAllowedMentions;
  message_reference?: RESTAPIMessageReference;
  flags?: number;
};

export type ChannelMessage = {
  id: string;
  author: { id: string };
  embeds: APIEmbed[];
};

export type Upload = {
  name: string;
  data: Blob;
};

export type PostedMessage = {
  id: string;
  attachments: APIAttachment[];
};

export type DiscordApi = {
  editReply: (token: string, message: Message) => Promise<void>;
  postMessage: (channelId: string, message: Message) => Promise<void>;
  postFiles: (channelId: string, message: Message, files: Upload[]) => Promise<PostedMessage>;
  editMessage: (channelId: string, messageId: string, message: Message) => Promise<void>;
  getMessage: (channelId: string, messageId: string) => Promise<PostedMessage>;
  listMessages: (channelId: string, before?: string) => Promise<ChannelMessage[]>;
  download: (url: string) => Promise<Blob>;
  registerCommands: (commands: RESTPutAPIApplicationGuildCommandsJSONBody) => Promise<void>;
};

type Body = { json?: unknown; form?: FormData };

const maxRetryMs = 10_000;
export const messagesPerPage = 100;
const cdnHosts = ['cdn.discordapp.com', 'media.discordapp.net'];

const waitFor = async (response: Response) => {
  const { retry_after: seconds = 1 } = (await response.json().catch(() => ({}))) as {
    retry_after?: number;
  };
  await Bun.sleep(Math.min(seconds * 1000, maxRetryMs));
};

const failed = (status: number, what: string) =>
  Object.assign(new Error(`Discord answered ${status} for ${what}`), { status });

const filesForm = (message: Message, files: Upload[]) => {
  const form = new FormData();
  form.append('payload_json', JSON.stringify(message));
  files.forEach((file, index) => {
    form.append(`files[${index}]`, file.data, file.name);
  });
  return form;
};

export const createDiscordApi = (
  config: DiscordConfig,
  fetcher: Fetch = defaultFetch
): DiscordApi => {
  const cdn = new Set([...cdnHosts, new URL(config.apiUrl).host]);

  const send = async (path: string, method: string, body: Body = {}, bot = false) => {
    const request = () =>
      fetcher(`${config.apiUrl}${path}`, {
        method,
        headers: {
          ...(body.json === undefined ? {} : { 'content-type': 'application/json' }),
          ...(bot ? { authorization: `Bot ${config.botToken}` } : {}),
        },
        body: body.json === undefined ? body.form : JSON.stringify(body.json),
      });
    const first = await request();
    const response = first.status === 429 ? await waitFor(first).then(request) : first;
    if (!response.ok) throw failed(response.status, method);
    return response;
  };

  const sendJson = async <T>(path: string, method: string, body: Body = {}) =>
    (await (await send(path, method, body, true)).json()) as T;

  return {
    editReply: async (token, message) => {
      await send(`/webhooks/${config.applicationId}/${token}/messages/@original`, 'PATCH', {
        json: message,
      });
    },
    postMessage: async (channelId, message) => {
      await send(`/channels/${channelId}/messages`, 'POST', { json: message }, true);
    },
    postFiles: (channelId, message, files) =>
      sendJson(`/channels/${channelId}/messages`, 'POST', { form: filesForm(message, files) }),
    editMessage: async (channelId, messageId, message) => {
      await send(`/channels/${channelId}/messages/${messageId}`, 'PATCH', { json: message }, true);
    },
    getMessage: (channelId, messageId) =>
      sendJson(`/channels/${channelId}/messages/${messageId}`, 'GET'),
    listMessages: (channelId, before) =>
      sendJson(
        `/channels/${channelId}/messages?limit=${messagesPerPage}${before ? `&before=${before}` : ''}`,
        'GET'
      ),
    download: async (url) => {
      if (!cdn.has(new URL(url).host)) throw new Error('Not a Discord file link');
      const response = await fetcher(url);
      if (!response.ok) throw failed(response.status, 'a file');
      return response.blob();
    },
    registerCommands: async (commands) => {
      await send(
        `/applications/${config.applicationId}/guilds/${config.guildId}/commands`,
        'PUT',
        { json: commands },
        true
      );
    },
  };
};
