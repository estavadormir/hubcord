import { type ChannelMessage, type DiscordApi, messagesPerPage } from '../discord';
import { deletedAnnouncement, issueUpdate, newIssueHeader } from '../format';
import type { IssuesEvent, IssueUpdate } from '../github';
import type { Deps } from '../interactions';
import { labelChannels } from './channels';
import type { Plan, Post } from './types';

export const searchPages = 5;

const issueUpdates: string[] = ['closed', 'reopened', 'deleted'] satisfies IssueUpdate[];

export const isIssueUpdate = (action: string): action is IssueUpdate =>
  issueUpdates.includes(action);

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

const channelPosts = async (
  deps: Deps,
  action: IssueUpdate,
  event: IssuesEvent,
  channelId: string
): Promise<Post[]> => {
  const { issue } = event;
  const original = await findAnnouncement(
    deps.discord,
    deps.config.discord.applicationId,
    channelId,
    issue.html_url
  ).catch((error) => {
    console.warn(`Could not look for the post of issue #${issue.number}`, error);
    return undefined;
  });
  const update = issueUpdate(action, issue, event.sender);
  if (!original) return [{ channelId, message: update }];
  const reply = {
    channelId,
    message: {
      ...update,
      message_reference: { message_id: original.id, fail_if_not_exists: false },
    },
  };
  return action === 'deleted'
    ? [{ channelId, edit: original.id, message: deletedAnnouncement(issue) }, reply]
    : [reply];
};

export const planUpdate = (
  deps: Deps,
  action: IssueUpdate,
  event: IssuesEvent
): Plan | undefined => {
  const channels = labelChannels(deps.config, event.issue.labels);
  if (!channels.length) return undefined;
  return async () =>
    (
      await Promise.all(channels.map((channelId) => channelPosts(deps, action, event, channelId)))
    ).flat();
};
