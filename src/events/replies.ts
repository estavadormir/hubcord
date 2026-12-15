import { type ChannelMessage, type DiscordApi, type Message, messagesPerPage } from '../discord';
import { newIssueHeader } from '../format';
import type { Issue } from '../github';

export const searchPages = 5;
const rememberedPosts = 500;

export type PostFinder = {
  find: (channelId: string, url: string) => Promise<string | undefined>;
  forget: (channelId: string, url: string) => void;
};

const isAnnouncement = (message: ChannelMessage, botId: string, url: string) =>
  message.author.id === botId &&
  message.embeds.some((embed) => embed.url === url && embed.author?.name === newIssueHeader);

export const findAnnouncement = (
  discord: DiscordApi,
  botId: string,
  channelId: string,
  url: string
) => {
  const search = async (page: number, before?: string): Promise<ChannelMessage | undefined> => {
    const messages = await discord.listMessages(channelId, before);
    const found = messages.find((message) => isAnnouncement(message, botId, url));
    const last = messages.at(-1);
    if (found || !last || messages.length < messagesPerPage || page >= searchPages) return found;
    return search(page + 1, last.id);
  };
  return search(1);
};

export const createPostFinder = (
  discord: DiscordApi,
  botId: string,
  limit = rememberedPosts
): PostFinder => {
  const known = new Map<string, string>();
  const key = (channelId: string, url: string) => `${channelId} ${url}`;
  return {
    find: async (channelId, url) => {
      const remembered = known.get(key(channelId, url));
      if (remembered) return remembered;
      const found = await findAnnouncement(discord, botId, channelId, url);
      if (!found) return undefined;
      known.set(key(channelId, url), found.id);
      const oldest = known.keys().next().value;
      if (known.size > limit && oldest) known.delete(oldest);
      return found.id;
    },
    forget: (channelId, url) => {
      known.delete(key(channelId, url));
    },
  };
};

export const lookUp = (finder: PostFinder, channelId: string, issue: Issue) =>
  finder.find(channelId, issue.html_url).catch((error) => {
    console.warn(`Could not look for the post of issue #${issue.number}`, error);
    return undefined;
  });

export const asReply = (message: Message, messageId?: string): Message =>
  messageId
    ? { ...message, message_reference: { message_id: messageId, fail_if_not_exists: false } }
    : message;
