import type { Config } from '../config';
import { commentReply } from '../format';
import type { IssueCommentEvent } from '../github';
import { trusted } from './authors';
import { asReply, lookUp, type PostFinder } from './replies';
import type { Plan } from './types';

const fromPeople = (config: Config, event: IssueCommentEvent) =>
  event.comment.user?.type !== 'Bot' &&
  trusted(config, event.comment.author_association) &&
  trusted(config, event.issue.author_association);

export const planComment = (
  config: Config,
  finder: PostFinder,
  event: IssueCommentEvent
): Plan | undefined => {
  const channelId = config.discord.issueChannelId;
  if (!channelId || event.action !== 'created' || event.issue.pull_request) return undefined;
  if (!fromPeople(config, event)) return undefined;
  return async () => {
    const original = await lookUp(finder, channelId, event.issue);
    return [{ channelId, message: asReply(commentReply(event.issue, event.comment), original) }];
  };
};
